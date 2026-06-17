export class JobBoardPublishingService {
  constructor({ providers = {} } = {}) {
    this.providers = providers;
  }

  async publish({ providerKey, requisition, posting }) {
    if (!["Open", "Approved"].includes(requisition.status)) return { published: false, reason: "requisition_not_approved" };
    const provider = this.providers[providerKey];
    if (!provider) return { published: false, reason: "provider_not_configured" };
    return provider.publish({ requisition, posting });
  }
}
