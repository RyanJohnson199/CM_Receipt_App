// Builds a one-page PDF around a single JPEG, with no libraries.
// The JPEG is embedded as-is (DCTDecode), so there is no re-compression.
(function () {
  const enc = new TextEncoder();

  // Letter size in points (1/72 inch).
  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN = 18;

  function jpegToPdf(jpegBytes, imgW, imgH) {
    // Fit the image inside the page margins, keeping its shape, centered.
    const maxW = PAGE_W - 2 * MARGIN;
    const maxH = PAGE_H - 2 * MARGIN;
    const scale = Math.min(maxW / imgW, maxH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const x = (PAGE_W - drawW) / 2;
    const y = (PAGE_H - drawH) / 2;
    const f = (n) => n.toFixed(2);

    const content = `q ${f(drawW)} 0 0 ${f(drawH)} ${f(x)} ${f(y)} cm /Im0 Do Q`;

    const parts = [];
    const offsets = [];
    let length = 0;
    const push = (data) => {
      const bytes = typeof data === 'string' ? enc.encode(data) : data;
      parts.push(bytes);
      length += bytes.length;
    };
    const obj = (n, body) => {
      offsets[n] = length;
      push(`${n} 0 obj\n${body}\nendobj\n`);
    };

    push('%PDF-1.4\n');
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker

    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      '/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');

    offsets[4] = length;
    push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
    push(jpegBytes);
    push('\nendstream\nendobj\n');

    obj(5, `<< /Length ${enc.encode(content).length} >>\nstream\n${content}\nendstream`);
    obj(6, '<< /Producer (CM Receipts) >>');

    const xrefStart = length;
    let xref = 'xref\n0 7\n0000000000 65535 f \n';
    for (let i = 1; i <= 6; i++) {
      xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    push(xref);
    push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

    const out = new Uint8Array(length);
    let pos = 0;
    for (const p of parts) { out.set(p, pos); pos += p.length; }
    return out;
  }

  window.CMPdf = { jpegToPdf };
})();
