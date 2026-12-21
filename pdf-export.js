/* Local A4 PDF generation. No chart data is sent to a server. */
(() => {
  'use strict';
  const WIDTH = 794, HEIGHT = 1123;
  const A4_WIDTH = '595.2756', A4_HEIGHT = '841.8898';

  const n = value => Number(value.toFixed(3));
  const hex = value => value.toString(16).toUpperCase().padStart(2,'0');

  // Preserve the system's Burmese shaping in the visual layer and map every glyph in the
  // aligned, nonprinting text layer to the original Unicode for search and copy.
  function encodePdf(images) {
    const encoder = new TextEncoder(), parts = [], offsets = [0];
    let length = 0;
    const write = value => {
      const bytes = typeof value === 'string' ? encoder.encode(value) : value;
      parts.push(bytes); length += bytes.byteLength;
    };
    const obj = (id, text, stream) => {
      offsets[id] = length;
      write(id + ' 0 obj\n' + text);
      if (stream) { write('\nstream\n'); write(stream); write('\nendstream'); }
      write('\nendobj\n');
    };
    const streamObj = (id,text) => obj(id,'<< /Length '+encoder.encode(text).length+' >>',text);
    write('%PDF-1.4\n');
    write(Uint8Array.of(37,226,227,207,211,10));
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+3*i)+' 0 R').join(' ')+'] >>');
    const charset = [...new Set(images.flatMap(page => page.lines.flatMap(line => [...line.text])))];
    const map = new Map(), fonts = [];
    const glyphId = 3 + images.length * 3;
    streamObj(glyphId,'1000 0 d0\n');
    for (let i=0; i<charset.length; i+=250) {
      const chars = charset.slice(i,i+250), fontId = glyphId+1+fonts.length*2, index=fonts.length;
      fonts.push('/F'+index+' '+fontId+' 0 R');
      const names = chars.map((ch,j) => {
        map.set(ch,[index,j+1]);
        return '/g'+(j+1);
      });
      const unicode = str => {
        let chars = '';
        for (let j=0;j<str.length;j++) chars += str.charCodeAt(j).toString(16).toUpperCase().padStart(4,'0');
        return chars;
      };
      let bf = '';
      for (let j=0;j<chars.length;j+=100) {
        const batch=chars.slice(j,j+100);
        bf += batch.length+' beginbfchar\n'+batch.map((ch,k)=>'<'+hex(j+k+1)+'> <'+unicode(ch)+'>').join('\n')+'\nendbfchar\n';
      }
      const cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /MyanmarText'+index+' def\n/CMapType 2 def\n1 begincodespacerange\n<01> <FA>\nendcodespacerange\n'+bf+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
      obj(fontId,'<< /Type /Font /Subtype /Type3 /FontBBox [0 -250 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << '+names.map(g=>g+' '+glyphId+' 0 R').join(' ')+' >> /Encoding << /Type /Encoding /Differences [1 '+names.join(' ')+'] >> /FirstChar 1 /LastChar '+chars.length+' /Widths ['+chars.map(()=>1000).join(' ')+'] /Resources << >> /ToUnicode '+(fontId+1)+' 0 R >>');
      streamObj(fontId+1,cmap);
    }
    const px = Number(A4_WIDTH)/WIDTH, py = Number(A4_HEIGHT)/HEIGHT;
    const searchable = ({text,x,y,w,size}) => {
      const chars = [...text], sizePt=n(size*px), step=w*px/chars.length;
      if (!step || !sizePt) return '';
      const tz=n(step/sizePt*100);
      let out = '', group = '', idx = -1, start = 0;
      const flush = () => {
        if (group) out += 'BT 3 Tr /F'+idx+' '+sizePt+' Tf '+tz+' Tz 1 0 0 1 '+n(x*px +start*step)+' '+n(Number(A4_HEIGHT)-y*py)+' Tm <'+group+'> Tj ET\n';
      };
      chars.forEach((ch,i)=>{
        const [font,num] = map.get(ch);
        if (font !== idx) { flush(); group=''; idx=font; start=i; }
        group += hex(num);
      });
      flush();
      return out;
    };
    images.forEach(({bytes,width,height,encoding,lines},i) => {
      const id = 3+3*i;
      obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+A4_WIDTH+' '+A4_HEIGHT+'] /Resources << /XObject << /Im0 '+(id+2)+' 0 R >> /Font << '+fonts.join(' ')+' >> >> /Contents '+(id+1)+' 0 R >>');
      const content = 'q\n'+A4_WIDTH+' 0 0 '+A4_HEIGHT+' 0 0 cm\n/Im0 Do\nQ\n'+lines.map(searchable).join('');
      streamObj(id+1,content);
      const filter=encoding==='flate'
        ? '/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /Columns '+width+' /BitsPerComponent 8 >>'
        : '/Filter /DCTDecode';
      obj(id+2,'<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 '+filter+' /Length '+bytes.byteLength+' >>',bytes);
    });
    const xref = length;
    write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) write(String(offset).padStart(10,'0')+' 00000 n \n');
    write('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }

  function collectTextLines(page) {
    const bounds = page.getBoundingClientRect();
    const walker = document.createTreeWalker(page,NodeFilter.SHOW_TEXT);
    const range = document.createRange(), lines=[];
    const segments = typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter('my',{granularity:'grapheme'}) : null;
    const visibleBox = box => box.width>0 && box.height>0 &&
      box.left >= bounds.left-1 && box.top >= bounds.top-1 &&
      box.right <= bounds.right+1 && box.bottom <= bounds.bottom+1;
    for (let node=walker.nextNode();node;node=walker.nextNode()) {
      const el=node.parentElement, value=node.data;
      if (!value.trim() || el.closest('svg,script,style,[hidden]')) continue;
      const css=getComputedStyle(el), size=parseFloat(css.fontSize);
      if (css.visibility!=='visible' || !size) continue;
      range.selectNodeContents(node);
      const rects=[...range.getClientRects()].filter(visibleBox);
      if (!rects.length) continue;
      const append=(text,box)=>{
        text=text.replace(/\s+/g,' ').trim();
        if (!text||!visibleBox(box)) return;
        lines.push({text,x:box.left-bounds.left,y:box.bottom-bounds.top-size*.18,w:box.width,size});
      };
      if (rects.length===1) { append(value,rects[0]); continue; }
      const pieces=segments ? segments.segment(value) : Array.from(value,(_,i)=>({index:i,segment:value[i]}));
      let first=-1, end=0, top=NaN;
      const commit=()=>{
        if(first<0) return;
        range.setStart(node,first); range.setEnd(node,end);
        append(value.slice(first,end),range.getBoundingClientRect());
      };
      for(const {index,segment} of pieces) {
        range.setStart(node,index); range.setEnd(node,index+segment.length);
        const box=range.getBoundingClientRect();
        if (!box.width||!box.height) continue;
        if(first<0||Math.abs(box.top-top)>1.5) {
          commit(); first=index; top=box.top;
        }
        end=index+segment.length;
      }
      commit();
    }
    return lines;
  }

  async function compactImage(canvas) {
    // Choose smaller of JPEG and lossless RGB with PNG row predictors. Avoid server conversion.
    const jpeg = await new Promise((resolve,reject) => canvas.toBlob(
      result => result ? resolve(result) : reject(new Error('Failed to create PDF page')), 'image/jpeg', .76));
    if (typeof CompressionStream !== 'function') return {bytes:new Uint8Array(await jpeg.arrayBuffer()),encoding:'jpeg'};
    try {
      const {width,height}=canvas, rgb=canvas.getContext('2d').getImageData(0,0,width,height).data;
      const stride=width*3+1, rows=new Uint8Array(stride*height);
      const sub=new Uint8Array(stride-1), up=new Uint8Array(stride-1);
      for(let y=0;y<height;y++){
        let leftCost=0, aboveCost=0;
        for(let x=0;x<width;x++) for(let c=0;c<3;c++){
          const at=(y*width+x)*4+c, now=rgb[at];
          const a=(now-(x?rgb[at-4]:0))&255, b=(now-(y?rgb[at-width*4]:0))&255;
          sub[3*x+c]=a; up[3*x+c]=b;
          leftCost+=Math.min(a,256-a); aboveCost+=Math.min(b,256-b);
        }
        const useSub=leftCost<=aboveCost;
        rows[y*stride]=useSub?1:2;
        rows.set(useSub?sub:up,y*stride+1);
      }
      const packed=new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
      if(packed.byteLength<jpeg.size) return {bytes:packed,encoding:'flate'};
    } catch (_) { /* Keep a compatible JPEG fallback. */ }
    return {bytes:new Uint8Array(await jpeg.arrayBuffer()),encoding:'jpeg'};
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
    const keepWithNext = node => node.matches('h2,h3,h4,.pred-card-head,.booklet-detail-heading,.booklet-note');
    const indivisible = node => node.matches('table,figure,.sheet-upper,.sheet-middle,.sheet-towers,.sheet-fig');
    const attach = (node, parents) => {
      let fragment = cloneClean(node);
      for (const parent of parents) {
        const wrapper = cloneClean(parent,false);
        wrapper.append(fragment);
        fragment = wrapper;
      }
      if (keepWithNext(node)) fragment.dataset.pdfKeepNext = 'true';
      content.append(fragment);
      return fragment;
    };
    const fits = () => content.scrollHeight <= content.clientHeight;
    function add(node, parents) {
      const firstTry = attach(node,parents);
      if (fits()) return;
      firstTry.remove();
      const oldPage = page, oldContent = content;
      const pending = [];
      for (let tail=content.lastElementChild;tail?.dataset.pdfKeepNext;tail=tail.previousElementSibling) pending.unshift(tail);
      if (content.childElementCount>pending.length) {
        newPage();
        content.append(...pending);
        const secondTry = attach(node,parents);
        if (fits()) return;
        secondTry.remove();
        oldContent.append(...pending);
        page.remove();
        pages.pop();
        page = oldPage;
        content = oldContent;
      }
      if (!indivisible(node) && /^(ARTICLE|SECTION|DIV)$/.test(node.tagName) && node.children.length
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
        const lines = collectTextLines(page);
        const canvas = await window.html2canvas(page,{
          logging:false, scale:1.35, width:WIDTH, height:HEIGHT,
          windowWidth:window.innerWidth, windowHeight:window.innerHeight, scrollX:0, scrollY:0,
          backgroundColor:'#fff', useCORS:false, removeContainer:true
        });
        try {
          images.push({...await compactImage(canvas),width:canvas.width,height:canvas.height,lines});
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
