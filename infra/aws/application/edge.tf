resource "aws_route53_zone" "public" { name = var.public_zone_name }
resource "aws_route53_zone" "private" {
  name = var.private_host
  vpc { vpc_id = aws_vpc.rmm.id }
}

resource "aws_acm_certificate" "regional" {
  domain_name               = var.public_host
  subject_alternative_names = [var.origin_host, var.private_host]
  validation_method         = "DNS"
  lifecycle { create_before_destroy = true }
}
resource "aws_route53_record" "regional_validation" {
  for_each = { for option in aws_acm_certificate.regional.domain_validation_options : option.domain_name => {
    name = option.resource_record_name, type = option.resource_record_type, value = option.resource_record_value
  } }
  zone_id         = aws_route53_zone.public.zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.value]
  ttl             = 60
  allow_overwrite = true
}
resource "aws_acm_certificate_validation" "regional" {
  certificate_arn         = aws_acm_certificate.regional.arn
  validation_record_fqdns = [for record in aws_route53_record.regional_validation : record.fqdn]
}

resource "aws_acm_certificate" "cloudfront" {
  provider          = aws.us_east_1
  domain_name       = var.public_host
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}
resource "aws_route53_record" "cloudfront_validation" {
  for_each = { for option in aws_acm_certificate.cloudfront.domain_validation_options : option.domain_name => {
    name = option.resource_record_name, type = option.resource_record_type, value = option.resource_record_value
  } }
  zone_id         = aws_route53_zone.public.zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.value]
  ttl             = 60
  allow_overwrite = true
}
resource "aws_acm_certificate_validation" "cloudfront" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.cloudfront.arn
  validation_record_fqdns = [for record in aws_route53_record.cloudfront_validation : record.fqdn]
}

resource "aws_security_group" "private_alb" {
  name_prefix = "${local.name}-private-alb-"
  vpc_id      = aws_vpc.rmm.id
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = compact([var.vpc_cidr, var.office_cidr])
  }
  egress {
    from_port       = 4141
    to_port         = 4141
    protocol        = "tcp"
    security_groups = [module.security.ecs_security_group_id]
  }
}
resource "aws_vpc_security_group_ingress_rule" "ecs_from_private_alb" {
  security_group_id            = module.security.ecs_security_group_id
  referenced_security_group_id = aws_security_group.private_alb.id
  from_port                    = 4141
  to_port                      = 4141
  ip_protocol                  = "tcp"
}

resource "aws_lb" "public" {
  name               = "${local.name}-public"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [module.security.alb_security_group_id]
  subnets            = [for az in local.azs : aws_subnet.public[az].id]
}
resource "aws_lb" "private" {
  name               = "${local.name}-private"
  internal           = true
  load_balancer_type = "application"
  security_groups    = [aws_security_group.private_alb.id]
  subnets            = [for az in local.azs : aws_subnet.private[az].id]
}
resource "aws_lb_target_group" "public" {
  name        = "${local.name}-public"
  port        = 4141
  protocol    = "HTTP"
  vpc_id      = aws_vpc.rmm.id
  target_type = "ip"
  health_check {
    path    = "/api/health"
    matcher = "200"
  }
}
resource "aws_lb_target_group" "private" {
  name        = "${local.name}-private"
  port        = 4141
  protocol    = "HTTP"
  vpc_id      = aws_vpc.rmm.id
  target_type = "ip"
  health_check {
    path    = "/api/health"
    matcher = "200"
  }
}
resource "aws_lb_listener" "public" {
  load_balancer_arn = aws_lb.public.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.regional.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.public.arn
  }
}
resource "aws_lb_listener" "private" {
  load_balancer_arn = aws_lb.private.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.regional.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.private.arn
  }
}
resource "aws_wafv2_web_acl_association" "public" {
  resource_arn = aws_lb.public.arn
  web_acl_arn  = module.security.waf_web_acl_arn
}

resource "aws_route53_record" "origin" {
  zone_id = aws_route53_zone.public.zone_id
  name    = var.origin_host
  type    = "A"
  alias {
    name                   = aws_lb.public.dns_name
    zone_id                = aws_lb.public.zone_id
    evaluate_target_health = true
  }
}
resource "aws_route53_record" "staff" {
  zone_id = aws_route53_zone.private.zone_id
  name    = var.private_host
  type    = "A"
  alias {
    name                   = aws_lb.private.dns_name
    zone_id                = aws_lb.private.zone_id
    evaluate_target_health = true
  }
}

resource "aws_cloudfront_distribution" "public" {
  enabled             = true
  aliases             = [var.public_host]
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  origin {
    domain_name = var.origin_host
    origin_id   = "rmm-public-alb"
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }
  default_cache_behavior {
    target_origin_id       = "rmm-public-alb"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods         = ["GET", "HEAD"]
    min_ttl                = 0
    default_ttl            = 0
    max_ttl                = 0
    forwarded_values {
      query_string = true
      headers      = ["*"]
      cookies { forward = "all" }
    }
  }
  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.cloudfront.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}
resource "aws_route53_record" "clients" {
  zone_id = aws_route53_zone.public.zone_id
  name    = var.public_host
  type    = "A"
  alias {
    name                   = aws_cloudfront_distribution.public.domain_name
    zone_id                = aws_cloudfront_distribution.public.hosted_zone_id
    evaluate_target_health = false
  }
}
