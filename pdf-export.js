/* Local A4 PDF generation. No chart data is sent to a server. */
(() => {
  'use strict';
  const WIDTH = 794, HEIGHT = 1123;
  const A4_WIDTH = '595.2756', A4_HEIGHT = '841.8898';

  function encodePdf(images) {
    const encoder = new TextEncoder();
    const parts = [], offsets = [0];
    let length = 0;
    const write = value => {
      const bytes = typeof value === 'string' ? encoder.encode(value) : value;
      parts.push(bytes);
      length += bytes.byteLength;
    };
    const obj = (id, text, stream) => {
      offsets[id] = length;
      write(id + ' 0 obj\n' + text);
      if (stream) { write('\nstream\n'); write(stream); write('\nendstream'); }
      write('\nendobj\n');
    };
    write('%PDF-1.4\n');
    write(Uint8Array.of(37,226,227,207,211,10));
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+3*i)+' 0 R').join(' ')+'] >>');
    images.forEach(({bytes,width,height},i) => {
      const id = 3+3*i;
      obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+A4_WIDTH+' '+A4_HEIGHT+'] /Resources << /XObject << /Im0 '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>');
      const content = 'q\n'+A4_WIDTH+' 0 0 '+A4_HEIGHT+' 0 0 cm\n/Im0 Do\nQ\n';
      obj(id+1,'<< /Length '+content.length+' >>',content);
      obj(id+2,'<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.byteLength+' >>',bytes);
    });
    const xref = length;
    write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) write(String(offset).padStart(10,'0')+' 00000 n \n');
    write('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }

  function cloneClean(node, deep = true) {
    const copy = node.cloneNode(deep);
    for (const el of [copy,...copy.querySelectorAll('[id],.hidden')]) {
      el.removeAttribute('id');
      el.classList.remove('hidden');
    }
    return copy;
  }

  function paginate(report, stage) {
    const pages = [];
    let page, content;
    const newPage = () => {
      page = document.createElement('article');
      page.className = 'booklet-export-page';
      content = document.createElement('section');
      content.className = 'booklet-export-content';
      page.append(content);
      stage.append(page);
      pages.push(page);
    };
    const attach = (node, parents) => {
      let fragment = cloneClean(node);
      for (const parent of parents) {
        const wrapper = cloneClean(parent,false);
        wrapper.append(fragment);
        fragment = wrapper;
      }
      content.append(fragment);
      return fragment;
    };
    const fits = () => content.scrollHeight <= content.clientHeight + 1;
    function add(node, parents) {
      const firstTry = attach(node,parents);
      if (fits()) return;
      firstTry.remove();
      const oldPage = page, oldContent = content;
      const hadContent = !!content.firstElementChild;
      if (hadContent) {
        newPage();
        const secondTry = attach(node,parents);
        if (fits()) return;
        secondTry.remove();
        // A long section starts in the remaining space and splits at child boundaries.
        page.remove();
        pages.pop();
        page = oldPage;
        content = oldContent;
      }
      if (/^(ARTICLE|SECTION|DIV)$/.test(node.tagName) && node.children.length
        && !Array.from(node.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())) {
        const chain = [node,...parents];
        for (const child of node.children) add(child,chain);
        return;
      }
      throw new Error('A PDF block is too tall: '+node.tagName+' '+node.className);
    }

    for (const node of report.children) {
      newPage();
      if (node.classList.contains('booklet-cover')) {
        content.append(cloneClean(node));
        continue;
      }
      const heading = node.firstElementChild;
      if (heading) add(heading,[node]);
      for (const child of Array.from(node.children).slice(1)) {
        if (child.classList.contains('calc-sheet') || child.classList.contains('stack-sm') || child.classList.contains('stack')) {
          for (const block of child.children) add(block,[child,node]);
        } else add(child,[node]);
      }
    }
    pages.forEach((p,i) => {
      if (!i) return;
      const number = document.createElement('p');
      number.className = 'booklet-export-number';
      number.textContent = String(i+1).replace(/[0-9]/g, digit => '၀၁၂၃၄၅၆၇၈၉'[+digit]);
      p.append(number);
    });
    return pages;
  }

  async function build(report,{signal,progress = () => {}} = {}) {
    if (typeof window.html2canvas !== 'function') throw new Error('PDF renderer is unavailable');
    if (document.fonts) await document.fonts.ready;
    if (signal?.aborted) throw new DOMException('Cancelled','AbortError');
    const stage = document.createElement('div');
    stage.className = 'booklet-export-stage';
    stage.setAttribute('aria-hidden','true');
    document.body.append(stage);
    try {
      const pages = paginate(report,stage);
      stage.replaceChildren();
      const images = [];
      for (const [i,page] of pages.entries()) {
        if (signal?.aborted) throw new DOMException('Cancelled','AbortError');
        progress(i+1,pages.length);
        stage.replaceChildren(page);
        const canvas = await window.html2canvas(page,{
          logging:false, scale:1.45, width:WIDTH, height:HEIGHT,
          windowWidth:window.innerWidth, windowHeight:window.innerHeight, scrollX:0, scrollY:0,
          backgroundColor:'#fff', useCORS:false, removeContainer:true
        });
        try {
          const jpeg = await new Promise((resolve,reject) => canvas.toBlob(
            result => result ? resolve(result) : reject(new Error('Failed to create PDF page')), 'image/jpeg', 0.83));
          images.push({bytes:new Uint8Array(await jpeg.arrayBuffer()),width:canvas.width,height:canvas.height});
        } finally {
          canvas.width = canvas.height = 0;
        }
      }
      return encodePdf(images);
    } finally {
      stage.remove();
    }
  }
  window.bookletPdf = {build};
})();
