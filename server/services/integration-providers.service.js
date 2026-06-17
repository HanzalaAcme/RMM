function notConfigured(provider) {
  return new Error(`${provider} production provider requires configured credentials.`);
}

export class IWorkforceIdentityProvider {
  async verifyToken() { throw new Error("Not implemented"); }
}

export class LocalWorkforceIdentityProvider extends IWorkforceIdentityProvider {
  async verifyToken({ user }) { return { verified: true, mode: "local", user }; }
}

export class EntraIdentityProvider extends IWorkforceIdentityProvider {
  async verifyToken() { throw notConfigured("Microsoft Entra ID"); }
}

export class IExternalIdentityProvider {
  async startCandidateLogin() { throw new Error("Not implemented"); }
  async verifyCandidateLogin() { throw new Error("Not implemented"); }
}

export class LocalCandidateOtpProvider extends IExternalIdentityProvider {
  async startCandidateLogin({ email }) { return { sent: false, mode: "local", email }; }
  async verifyCandidateLogin({ candidate }) { return { verified: true, mode: "local", candidate }; }
}

export class EntraExternalIdProvider extends IExternalIdentityProvider {
  async startCandidateLogin() { throw notConfigured("Microsoft Entra External ID"); }
  async verifyCandidateLogin() { throw notConfigured("Microsoft Entra External ID"); }
}

export class IGraphCalendarProvider {
  async getPanelAvailability() { throw new Error("Not implemented"); }
  async createInterviewEvent() { throw new Error("Not implemented"); }
  async rescheduleEvent() { throw new Error("Not implemented"); }
  async cancelEvent() { throw new Error("Not implemented"); }
  async createTeamsMeetingLink() { throw new Error("Not implemented"); }
}

export class MockGraphCalendarProvider extends IGraphCalendarProvider {
  async getPanelAvailability() { return { slots: [] }; }
  async createInterviewEvent({ interviewId }) { return { externalEventId: `mock-graph-${interviewId}`, meetingUrl: `https://teams.microsoft.example/rmm/${interviewId}` }; }
  async rescheduleEvent() { return { status: "rescheduled" }; }
  async cancelEvent() { return { status: "cancelled" }; }
  async createTeamsMeetingLink({ interviewId }) { return { meetingUrl: `https://teams.microsoft.example/rmm/${interviewId}` }; }
}

export class GraphCalendarProvider extends IGraphCalendarProvider {
  async getPanelAvailability() { throw notConfigured("Microsoft Graph Calendar"); }
  async createInterviewEvent() { throw notConfigured("Microsoft Graph Calendar"); }
  async rescheduleEvent() { throw notConfigured("Microsoft Graph Calendar"); }
  async cancelEvent() { throw notConfigured("Microsoft Graph Calendar"); }
  async createTeamsMeetingLink() { throw notConfigured("Microsoft Graph Teams"); }
}

export class IDocumentStorageProvider {
  async putObject() { throw new Error("Not implemented"); }
  async getObject() { throw new Error("Not implemented"); }
}

export class AzureBlobStorageProvider extends IDocumentStorageProvider {
  async putObject() { throw notConfigured("Azure Blob Storage"); }
  async getObject() { throw notConfigured("Azure Blob Storage"); }
}

export class IMessageBusProvider {
  async publish() { throw new Error("Not implemented"); }
}

export class LocalOutboxBusProvider extends IMessageBusProvider {
  async publish(payload) { return { queued: true, mode: "local", payload }; }
}

export class AzureServiceBusProvider extends IMessageBusProvider {
  async publish() { throw notConfigured("Azure Service Bus"); }
}

export class IESignatureProvider {
  async sendEnvelope() { throw new Error("Not implemented"); }
}

export class LocalESignatureProvider extends IESignatureProvider {
  async sendEnvelope({ offerId }) { return { sent: false, mode: "local", offerId }; }
}

export class DocuSignProvider extends IESignatureProvider {
  async sendEnvelope() { throw notConfigured("DocuSign"); }
}

export class AdobeSignProvider extends IESignatureProvider {
  async sendEnvelope() { throw notConfigured("Adobe Sign"); }
}

export class INotificationProvider {
  async send() { throw new Error("Not implemented"); }
}

export class LocalNotificationProvider extends INotificationProvider {
  async send(payload) { return { sent: false, queued: true, mode: "local", payload }; }
}

export class SmtpEmailProvider extends INotificationProvider {
  async send(payload) { return { provider: "smtp", queued: true, payload }; }
}

export class SendGridEmailProvider extends INotificationProvider {
  async send() { throw notConfigured("SendGrid"); }
}

export class TwilioSmsProvider extends INotificationProvider {
  async send() { throw notConfigured("Twilio SMS"); }
}

export class TwilioWhatsAppProvider extends INotificationProvider {
  async send() { throw notConfigured("Twilio WhatsApp"); }
}

export class IJobBoardProvider {
  async publish() { throw new Error("Not implemented"); }
  async withdraw() { throw new Error("Not implemented"); }
  async syncStatus() { throw new Error("Not implemented"); }
}

export class LocalJobBoardProvider extends IJobBoardProvider {
  async publish({ posting }) { return { published: false, mode: "local", posting }; }
  async withdraw({ posting }) { return { withdrawn: false, mode: "local", posting }; }
  async syncStatus({ posting }) { return { synced: true, mode: "local", posting }; }
}

export class LinkedInJobBoardProvider extends IJobBoardProvider {
  async publish() { throw notConfigured("LinkedIn"); }
  async withdraw() { throw notConfigured("LinkedIn"); }
  async syncStatus() { throw notConfigured("LinkedIn"); }
}

export class BaytJobBoardProvider extends IJobBoardProvider {
  async publish() { throw notConfigured("Bayt"); }
  async withdraw() { throw notConfigured("Bayt"); }
  async syncStatus() { throw notConfigured("Bayt"); }
}

export class GulfTalentJobBoardProvider extends IJobBoardProvider {
  async publish() { throw notConfigured("GulfTalent"); }
  async withdraw() { throw notConfigured("GulfTalent"); }
  async syncStatus() { throw notConfigured("GulfTalent"); }
}

export class NaukriGulfJobBoardProvider extends IJobBoardProvider {
  async publish() { throw notConfigured("NaukriGulf"); }
  async withdraw() { throw notConfigured("NaukriGulf"); }
  async syncStatus() { throw notConfigured("NaukriGulf"); }
}

export class IAssessmentProvider {
  async normalizeResult() { throw new Error("Not implemented"); }
}

export class LocalAssessmentProvider extends IAssessmentProvider {
  async normalizeResult(payload) { return { mode: "local", payload }; }
}

export class ProductionAssessmentProvider extends IAssessmentProvider {
  async normalizeResult() { throw notConfigured("Assessment"); }
}

export class IBackgroundCheckProvider {
  async normalizeResult() { throw new Error("Not implemented"); }
}

export class LocalBackgroundCheckProvider extends IBackgroundCheckProvider {
  async normalizeResult(payload) { return { mode: "local", payload }; }
}

export class ProductionBackgroundCheckProvider extends IBackgroundCheckProvider {
  async normalizeResult() { throw notConfigured("Background Check"); }
}

export class IAiGenerationProvider {
  async generateJson() { throw new Error("Not implemented"); }
}

export class LocalAiGenerationProvider extends IAiGenerationProvider {
  async generateJson({ fallback }) { return { used: false, mode: "local", result: fallback }; }
}

export class AzureOpenAiProvider extends IAiGenerationProvider {
  async generateJson() { throw notConfigured("Azure OpenAI"); }
}

export class IVectorSearchProvider {
  async search() { throw new Error("Not implemented"); }
}

export class LocalVectorSearchProvider extends IVectorSearchProvider {
  async search({ results = [] }) { return { mode: "local", results }; }
}

export class AzureAiSearchProvider extends IVectorSearchProvider {
  async search() { throw notConfigured("Azure AI Search"); }
}

export class IAnalyticsExportProvider {
  async exportReport() { throw new Error("Not implemented"); }
}

export class LocalAnalyticsExportProvider extends IAnalyticsExportProvider {
  async exportReport({ rows = [] }) { return { mode: "local", rows }; }
}

export class PowerBiProvider extends IAnalyticsExportProvider {
  async exportReport() { throw notConfigured("Power BI"); }
}
