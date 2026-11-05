data "aws_availability_zones" "available" { state = "available" }

locals {
  name = "acme-rmm-${var.environment}"
  azs  = slice(data.aws_availability_zones.available.names, 0, 2)
}

resource "aws_vpc" "rmm" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}

resource "aws_internet_gateway" "rmm" {
  vpc_id = aws_vpc.rmm.id
  tags   = { Name = "${local.name}-igw" }
}

resource "aws_subnet" "public" {
  for_each                = toset(local.azs)
  vpc_id                  = aws_vpc.rmm.id
  availability_zone       = each.key
  cidr_block              = cidrsubnet(var.vpc_cidr, 8, index(local.azs, each.key))
  map_public_ip_on_launch = false
  tags                    = { Name = "${local.name}-public-${each.key}" }
}

resource "aws_subnet" "private" {
  for_each          = toset(local.azs)
  vpc_id            = aws_vpc.rmm.id
  availability_zone = each.key
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, 10 + index(local.azs, each.key))
  tags              = { Name = "${local.name}-private-${each.key}" }
}

resource "aws_subnet" "database" {
  for_each          = toset(local.azs)
  vpc_id            = aws_vpc.rmm.id
  availability_zone = each.key
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, 20 + index(local.azs, each.key))
  tags              = { Name = "${local.name}-db-${each.key}" }
}

resource "aws_route_table" "public" { vpc_id = aws_vpc.rmm.id }
resource "aws_route" "internet" {
  route_table_id         = aws_route_table.public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.rmm.id
}
resource "aws_route_table_association" "public" {
  for_each       = aws_subnet.public
  subnet_id      = each.value.id
  route_table_id = aws_route_table.public.id
}

resource "aws_eip" "nat" { domain = "vpc" }
resource "aws_nat_gateway" "rmm" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[local.azs[0]].id
  depends_on    = [aws_internet_gateway.rmm]
}
resource "aws_route_table" "private" { vpc_id = aws_vpc.rmm.id }
resource "aws_route" "private_outbound" {
  route_table_id         = aws_route_table.private.id
  destination_cidr_block = "0.0.0.0/0"
  nat_gateway_id         = aws_nat_gateway.rmm.id
}
resource "aws_route_table_association" "private" {
  for_each       = aws_subnet.private
  subnet_id      = each.value.id
  route_table_id = aws_route_table.private.id
}
resource "aws_route_table" "database" { vpc_id = aws_vpc.rmm.id }
resource "aws_route_table_association" "database" {
  for_each       = aws_subnet.database
  subnet_id      = each.value.id
  route_table_id = aws_route_table.database.id
}

resource "aws_security_group" "endpoints" {
  name_prefix = "${local.name}-endpoint-"
  vpc_id      = aws_vpc.rmm.id
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_vpc_endpoint" "interface" {
  for_each            = toset(["ecr.api", "ecr.dkr", "logs", "secretsmanager", "sqs", "events", "kms"])
  vpc_id              = aws_vpc.rmm.id
  service_name        = "com.amazonaws.${var.aws_region}.${each.key}"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [for az in local.azs : aws_subnet.private[az].id]
  security_group_ids  = [aws_security_group.endpoints.id]
  private_dns_enabled = true
}
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.rmm.id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private.id]
}

resource "aws_vpn_gateway" "office" {
  count  = var.vpn_customer_gateway_ip == "" ? 0 : 1
  vpc_id = aws_vpc.rmm.id
}
resource "aws_customer_gateway" "office" {
  count      = var.vpn_customer_gateway_ip == "" ? 0 : 1
  bgp_asn    = var.vpn_bgp_asn
  ip_address = var.vpn_customer_gateway_ip
  type       = "ipsec.1"
}
resource "aws_vpn_connection" "office" {
  count               = var.vpn_customer_gateway_ip == "" ? 0 : 1
  customer_gateway_id = aws_customer_gateway.office[0].id
  vpn_gateway_id      = aws_vpn_gateway.office[0].id
  type                = "ipsec.1"
  static_routes_only  = false
}
resource "aws_vpn_gateway_route_propagation" "private" {
  count          = var.vpn_customer_gateway_ip == "" ? 0 : 1
  vpn_gateway_id = aws_vpn_gateway.office[0].id
  route_table_id = aws_route_table.private.id
}
