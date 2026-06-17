export class PowerBiExportAdapter {
  exportDataset({ reportName, rows }) {
    return {
      provider: "power-bi",
      reportName,
      rows,
      status: "stubbed"
    };
  }
}
