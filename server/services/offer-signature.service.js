export class OfferSignatureService {
  constructor({ provider }) {
    this.provider = provider;
  }

  async sendForSignature({ offer }) {
    if (!["Issued", "Approved", "Signature Requested"].includes(offer.status)) {
      return { sent: false, reason: "internal_approval_required" };
    }
    return this.provider.sendEnvelope({ offer });
  }
}
