declare const qz: any;

let securitySet = false;

// Connects to QZ Tray with a certificate + signed requests, so the "Allow / Block"
// popup is trusted and "Remember this decision" works (popup stops after once).
// If the certificate or signing is not available, QZ falls back to the old popup.
// Plan: qz-tray-certificate.pending.md
export async function connectQZ(): Promise<void> {
  if (!securitySet) {
    qz.security.setCertificatePromise((resolve: any, reject: any) => {
      fetch('/qz/digital-certificate.txt', { cache: 'no-store' })
        .then((r) => (r.ok ? r.text() : Promise.reject(r.statusText)))
        .then(resolve, reject);
    });

    qz.security.setSignatureAlgorithm('SHA512');
    qz.security.setSignaturePromise((toSign: string) => (resolve: any, reject: any) => {
      fetch('/api/qz/sign', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: toSign }),
      })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.statusText)))
        .then((d) => resolve(d.signature), reject);
    });
    securitySet = true;
  }
  if (!qz.websocket.isActive()) await qz.websocket.connect();
}
