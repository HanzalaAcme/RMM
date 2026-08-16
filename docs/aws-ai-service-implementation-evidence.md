# ACME RMM AWS AI Service Implementation Evidence

**Prepared for:** ACME Global Hub management  
**Project:** ACME Global Recruitment Management Module  
**Evidence date:** 26 July 2026

## Executive statement

The RMM now has an expanded AWS AI adapter layer. AWS managed services are not copied or installed inside the application; the application calls them through AWS SDK adapters authorized by IAM. This preserves the existing RMM workflow, tenant controls, human review gates, audit trail, and local fallbacks while allowing AWS services to be activated per environment.

The delivered code includes adapters for Amazon Bedrock, Amazon Textract, Amazon Comprehend, Amazon Transcribe, Amazon Bedrock Knowledge Bases, and Amazon SageMaker. Amazon Textract is also wired into the live CV parsing route as an OCR fallback when local PDF or DOCX text extraction is insufficient. The remaining new adapters are code-ready integration points and are deliberately configuration-gated until AWS resources, IAM policies, model access, and sandbox validation are supplied.

No provider is represented as live merely because adapter code exists. At the evidence date, the local environment reports all six AWS AI services as disabled and not configured. This is an expected safe state, not a defect.

## Delivered AWS AI service map

| AWS service | RMM capability | Delivered state | Activation still required |
|---|---|---|---|
| Amazon Bedrock | CV normalization, summaries, job descriptions, candidate communications, screening assistance, interview summaries, analytics explanations | Existing functional generation adapter retained; guardrail configuration supported | Model access, IAM, model ID, optional Guardrail ID, sandbox validation |
| Amazon Textract | OCR and text extraction from uploaded CVs | New SDK adapter implemented and wired into candidate CV parsing as a quality-gated fallback | Enable flag, IAM permission, supported document validation |
| Amazon Comprehend | Dominant language, key phrases, and PII entity detection | New SDK adapter implemented and unit-tested | Enable flag, IAM permission, workflow-level policy approval before automatic use |
| Amazon Transcribe | Interview and call transcription with speaker labels | New start/status adapter implemented and unit-tested | Private S3 transcript bucket, IAM, retention policy, consent workflow, sandbox validation |
| Bedrock Knowledge Bases | Grounded retrieval over approved policies, job material, and controlled recruitment knowledge | New retrieval adapter implemented and unit-tested | Knowledge Base, data source, tenant metadata filtering, IAM, ingestion and evaluation |
| Amazon SageMaker | Optional custom candidate or risk scoring endpoint | New endpoint invocation adapter implemented and unit-tested | Approved endpoint/model, model card, bias testing, monitoring, IAM, human-review policy |

## Supporting AWS platform services already represented

- Amazon S3 for controlled document storage and Transcribe media/output.
- Amazon SQS and the existing RMM outbox pattern for reliable asynchronous processing.
- Amazon RDS/Aurora PostgreSQL direction alongside the current SQLite development runtime.
- Amazon CloudWatch readiness for operational logs and provider telemetry.
- Amazon Cognito readiness for staff and client identity.
- AWS security infrastructure and deployment documentation already present in the repository.

These are supporting platform services. They should not be counted as AI models, but they are necessary for secure, observable, and reliable AI workflows.

## Implementation details

### Provider configuration and truthful status

`server/ai/aws-ai-config.js` defines explicit enablement and configuration checks for each new service. Placeholder values are rejected. Disabled services remain disabled even if a general AWS region is present.

`server/services/provider-readiness.service.js` exposes the services in the provider catalog with:

- a named adapter contract;
- the local fallback;
- required configuration groups;
- enabled/configured/validation state;
- masked credential metadata;
- last validation and provider-call status.

### Concrete AWS SDK adapters

`server/providers/ai/aws-ai.providers.js` contains:

- `TextractDocumentProvider`;
- `ComprehendLanguageProvider`;
- `TranscribeInterviewProvider`;
- `BedrockKnowledgeBaseProvider`;
- `SageMakerScoringProvider`.

Every adapter refuses execution when its environment is not configured. No secret, credential, or provider result is invented.

### Live CV parsing integration

`server/routes/candidates.routes.js` now uses Amazon Textract only when local document extraction is not sufficiently readable. The route:

1. tries local extraction first;
2. quality-checks the extracted text;
3. invokes Textract only when configured and needed;
4. uses the better text result;
5. records OCR success or failure in the audit trail;
6. retains deterministic and reviewed AI fallbacks;
7. leaves uncertain fields blank instead of creating random candidate data.

This limits cost and avoids unnecessary external processing while improving difficult CV handling.

## Verification evidence

Completed on 26 July 2026:

- AWS AI provider adapter unit tests: passed.
- Full `npm test`: passed.
- Service, API, security, tenant-isolation, Recruitment Services, and React regression suites: passed.
- React test result: 12 files passed, 21 tests passed.
- Production frontend build: passed.

The AWS adapter unit tests use mocked AWS SDK clients. They verify request construction, response normalization, configuration gating, and safe failure without requiring or exposing real credentials.

## What is complete versus what remains

### Complete in the RMM codebase

- AWS SDK dependencies and provider adapters.
- Explicit configuration gates.
- Provider catalog and readiness reporting.
- Masked configuration visibility.
- Textract fallback wiring in CV intake.
- Audit evidence for OCR results.
- Unit coverage for all five newly added adapters.
- Existing Bedrock adapter retained.
- Environment templates for deployment teams.
- Local deterministic fallbacks and human decision ownership.

### Requires AWS account work

- Enable Bedrock model access in the target region.
- Create least-privilege IAM roles for each service.
- Create private encrypted S3 buckets and retention rules for CVs/transcripts.
- Provision and ingest an approved Bedrock Knowledge Base.
- Provision a SageMaker endpoint only if a governed custom model is approved.
- Configure CloudWatch alarms, budgets, and provider dashboards.
- Run sandbox tests with non-production data.
- Perform privacy, bias, accuracy, prompt-injection, and tenant-isolation validation.
- Approve production activation service by service.

## Recommended activation sequence

1. **Amazon Textract** - activate first because it improves the current CV parsing path with limited workflow disruption.
2. **Amazon Bedrock with Guardrails** - activate for reviewed generation and summarization use cases.
3. **Amazon Comprehend** - activate for language, key-phrase, and PII assistance after policy review.
4. **Amazon Transcribe** - activate after consent, storage, and retention controls are complete.
5. **Bedrock Knowledge Bases** - activate after tenant metadata filtering and retrieval evaluation.
6. **Amazon SageMaker** - activate only when ACME has a justified custom-model requirement and governance evidence.

## Management conclusion

The requested AWS AI expansion has been implemented at the application-adapter level without replacing the RMM modules or weakening protected workflows. The software is prepared to consume multiple AWS AI services through a governed architecture. Amazon Textract is connected to a real RMM workflow; Bedrock remains the primary generation adapter; the other new adapters are implemented, tested, visible in readiness reporting, and await AWS-side provisioning and controlled validation.

This approach provides credible AWS integration evidence while avoiding a misleading claim that unconfigured cloud services are already production-active.
