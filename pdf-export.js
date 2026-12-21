/* Local A4 PDF generation. No chart data is sent to a server. */
(() => {
  'use strict';
  const WIDTH = 794, HEIGHT = 1123;
  // Body and cover start at 49 CSS px; the outer 38 px are reserved blank space.
  const MARGIN_GUARD = 38;
  const A4_WIDTH = '595.2756', A4_HEIGHT = '841.8898';

  const n = value => Number(value.toFixed(3));
  const unicodeHex = text => Array.from({length:text.length},(_,i)=>text.charCodeAt(i).toString(16).toUpperCase().padStart(4,'0')).join('');
  const cidHex = value => value.toString(16).toUpperCase().padStart(4,'0');
  const FONT_FAMILY = 'Modern Sann Text';
  const VECTOR_BLOCK = '.pred-para,.reason-prose p,.pred-card-title,.pred-card-head .pill > span,.booklet-export-number,.booklet-chart-notes .sheet-zeya-explain p,.booklet-chart-notes .sheet-nit-notice > span';
  let openTypeReady;

  function fontMetrics(bytes) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const dir=new Map();
    for(let i=0;i<view.getUint16(4);i++){
      const at=12+i*16;
      dir.set(String.fromCharCode(...bytes.subarray(at,at+4)),view.getUint32(at+8));
    }
    const head=dir.get('head'), hhea=dir.get('hhea'), hmtx=dir.get('hmtx');
    const units=view.getUint16(head+18), scale=value=>Math.round(value*1000/units);
    const count=view.getUint16(hhea+34);
    return {
      upem:units, ascent:scale(view.getInt16(hhea+4)), descent:scale(view.getInt16(hhea+6)),
      bbox:[36,38,40,42].map(i=>scale(view.getInt16(head+i))),
      width:gid=>scale(view.getUint16(hmtx+4*Math.min(gid,count-1)))
    };
  }

  function getOpenType() {
    if (!openTypeReady) openTypeReady=(async()=>{
      const hb=await import('./vendor/text/index.mjs');
      const fonts=await Promise.all(['Regular','Bold'].map(async(weight,i)=>{
        const response=await fetch('./vendor/text/ModernSannText-'+weight+'.ttf?v=2');
        if(!response.ok) throw new Error('Myanmar PDF font could not be downloaded');
        const buffer=await response.arrayBuffer(), bytes=new Uint8Array(buffer);
        const font=new hb.Font(new hb.Face(new hb.Blob(buffer),0));
        await document.fonts.load((i ? 'bold' : 'normal')+' 20px "'+FONT_FAMILY+'"', 'မြန်မာ abc');
        return {font,bytes,weight,metrics:fontMetrics(bytes)};
      }));
      return {hb,fonts};
    })().catch(error=>{openTypeReady=null;throw error;});
    return openTypeReady;
  }

  function shapeTextLine(line, openType) {
    const {hb,fonts}=openType, font=fonts[line.font];
    const buffer=new hb.Buffer();
    buffer.addText(line.text);
    buffer.guessSegmentProperties();
    hb.shape(font.font,buffer);
    const infos=buffer.getGlyphInfos(), pos=buffer.getGlyphPositions();
    if(!infos.length || infos.some(g=>g.codepoint===0)) return null;
    const clusters=[...new Set(infos.map(g=>g.cluster))].sort((a,b)=>a-b);
    const words=new Map(clusters.map((start,i)=>[start,line.text.slice(start,clusters[i+1]??line.text.length)]));
    let x=0;
    const glyphs=infos.map((g,i)=>{
      const p=pos[i];
      const out={gid:g.codepoint,text:words.get(g.cluster)||'\u200B',x:x+p.xOffset,y:p.yOffset};
      words.delete(g.cluster);
      x+=p.xAdvance;
      return out;
    });
    return x>0 ? {...line,glyphs,advance:x} : null;
  }

  function encodePdf(images,openType) {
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
    const fonts = [];
    // True embedded TrueType text for the reading. A CID is mapped to a shaped glyph and its
    // original Unicode cluster; combining-mark positions come from HarfBuzz, not glyph order.
    const vectorMaps=openType.fonts.map(()=>new Map());
    for(const page of images) for(const run of page.vector) for(const g of run.glyphs){
      const m=vectorMaps[run.font], key=g.gid+'|'+g.text;
      if(!m.has(key)) m.set(key,{cid:m.size+1,...g});
      g.cid=m.get(key).cid;
    }
    let nextId=3+images.length*3;
    vectorMaps.forEach((map,index)=>{
      if(!map.size) return;
      const font=openType.fonts[index], met=font.metrics;
      const id=nextId; nextId+=6;
      const tag='/ModernSannText-'+font.weight;
      fonts.push('/V'+index+' '+id+' 0 R');
      obj(id,'<< /Type /Font /Subtype /Type0 /BaseFont '+tag+' /Encoding /Identity-H /DescendantFonts ['+(id+1)+' 0 R] /ToUnicode '+(id+4)+' 0 R >>');
      const entries=[...map.values()];
      obj(id+1,'<< /Type /Font /Subtype /CIDFontType2 /BaseFont '+tag+' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor '+(id+2)+' 0 R /CIDToGIDMap '+(id+5)+' 0 R /W [1 ['+entries.map(g=>met.width(g.gid)).join(' ')+']] >>');
      obj(id+2,'<< /Type /FontDescriptor /FontName '+tag+' /Flags 4 /FontBBox ['+met.bbox.join(' ')+'] /ItalicAngle 0 /Ascent '+met.ascent+' /Descent '+met.descent+' /CapHeight 700 /StemV '+(index?110:80)+' /FontFile2 '+(id+3)+' 0 R >>');
      obj(id+3,'<< /Length '+font.bytes.byteLength+' /Length1 '+font.bytes.byteLength+' >>',font.bytes);
      let cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /VectorMyanmar'+index+' def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
      for(let i=0;i<entries.length;i+=100){
        const batch=entries.slice(i,i+100);
        cmap+=batch.length+' beginbfchar\n'+batch.map(g=>'<'+cidHex(g.cid)+'> <'+unicodeHex(g.text)+'>').join('\n')+'\nendbfchar\n';
      }
      streamObj(id+4,cmap+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n');
      const gids=new Uint8Array((entries.length+1)*2);
      const view=new DataView(gids.buffer);
      entries.forEach(g=>view.setUint16(2*g.cid,g.gid));
      obj(id+5,'<< /Length '+gids.byteLength+' >>',gids);
    });
    const px = Number(A4_WIDTH)/WIDTH, py = Number(A4_HEIGHT)/HEIGHT;
    const visibleText = run => {
      const met=openType.fonts[run.font].metrics;
      const size=run.size*px, width=run.w*px;
      const scale=width/(run.advance*size/met.upem);
      const rgb=run.rgb.map(v=>n(v/255)).join(' ');
      const x0=run.x*px, y0=Number(A4_HEIGHT)-run.y*py;
      return '/Span << /ActualText <FEFF'+unicodeHex(run.text)+'> >> BDC\n'+
        'BT /V'+run.font+' '+n(size)+' Tf 0 Tr 100 Tz 0 Ts 0 Tc 0 Tw '+rgb+' rg\n'+run.glyphs.map(g=>
          n(scale)+' 0 0 1 '+n(x0+g.x*width/run.advance)+' '+n(y0+g.y*size/met.upem)+' Tm <'+cidHex(g.cid)+'> Tj\n'
        ).join('')+'ET\nEMC\n';
    };

    images.forEach(({bytes,width,height,encoding,vector},i) => {
      const id = 3+3*i;
      obj(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+A4_WIDTH+' '+A4_HEIGHT+'] /Resources << /XObject << /Im0 '+(id+2)+' 0 R >> /Font << '+fonts.join(' ')+' >> >> /Contents '+(id+1)+' 0 R >>');
      const insetX = MARGIN_GUARD*px, insetY = MARGIN_GUARD*py;
      // The guard also applies to embedded text. Leave the bottom page number in place.
      const clip = n(insetX)+' 0 '+n(Number(A4_WIDTH)-2*insetX)+' '+n(Number(A4_HEIGHT)-insetY)+' re W n\n';
      const content = 'q\n'+clip+'q\n'+A4_WIDTH+' 0 0 '+A4_HEIGHT+' 0 0 cm\n/Im0 Do\nQ\n'+vector.map(run=>'q\n'+visibleText(run)+'Q\n').join('')+'Q\n';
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

  // Use a single painter for each paragraph. Only suppress raster text after
  // every non-space grapheme has been assigned to an on-page shaped run.
  function paintTextLayer(page,openType) {
    const bounds=page.getBoundingClientRect(), range=document.createRange();
    const context=document.createElement('canvas').getContext('2d');
    const segmenter=typeof Intl.Segmenter==='function'
      ? new Intl.Segmenter('my',{granularity:'grapheme'}) : null;
    const vector=[];
    for(const block of page.querySelectorAll(VECTOR_BLOCK)) {
      const runs=[];
      let safe=true;
      const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
      for(let node=walker.nextNode();node && safe;node=walker.nextNode()) {
        const value=node.data, el=node.parentElement;
        if(!value.trim() || el.closest('[hidden]')) continue;
        const css=getComputedStyle(el), size=parseFloat(css.fontSize);
        if(css.visibility!=='visible') continue;
        const font=Number(css.fontWeight)>=600?1:0;
        const rgb=(css.color.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
        if(!size || rgb.length!==3) {safe=false;break;}
        context.font=(font?'bold ':'normal ')+size+'px "'+FONT_FAMILY+'"';
        const m=context.measureText('မြန်မာ');
        const boxAt=(start,end,includeZero=false)=>{
          range.setStart(node,start); range.setEnd(node,end);
          return [...range.getClientRects()].filter(b=>(includeZero || b.width>0) && b.height>0);
        };
        const addRun=(start,end)=>{
          const raw=value.slice(start,end), word=raw.trim();
          if(!word) return true;
          start+=raw.length-raw.trimStart().length;
          const boxes=boxAt(start,start+word.length);
          if(!boxes.length || boxes.some(b=>Math.abs(b.top-boxes[0].top)>1.5 ||
              b.left<bounds.left-1 || b.right>bounds.right+1 ||
              b.top<bounds.top-1 || b.bottom>bounds.bottom+1)) return false;
          const left=Math.min(...boxes.map(b=>b.left)), right=Math.max(...boxes.map(b=>b.right));
          const box=boxes[0];
          const y=Number.isFinite(m.fontBoundingBoxAscent) && Number.isFinite(m.fontBoundingBoxDescent)
            ? box.top+(box.height-m.fontBoundingBoxAscent-m.fontBoundingBoxDescent)/2+m.fontBoundingBoxAscent
            : box.bottom-size*.18;
          const shaped=shapeTextLine({text:word.replace(/\s+/g,' '),x:left-bounds.left,y:y-bounds.top,w:right-left,size,font,rgb},openType);
          if(!shaped) return false;
          runs.push(shaped);
          return true;
        };
        const boxes=boxAt(0,value.length);
        if(boxes.length && boxes.every(b=>Math.abs(b.top-boxes[0].top)<=1.5)) {
          safe=addRun(0,value.length);
          continue;
        }
        // Do not split a Myanmar cluster on engines that cannot segment graphemes.
        if(!segmenter) {safe=false;break;}
        let first=-1, end=0, top=NaN;
        for(const {index,segment} of segmenter.segment(value)){
          // WebKit can assign zero width to a consonant participating in a
          // larger Myanmar cluster. Its line position is still valid.
          const part=boxAt(index,index+segment.length,true);
          if(!part.length){
            if(segment.trim() && !/^[\u200B-\u200D\uFEFF]+$/.test(segment)){safe=false;break;}
            continue;
          }
          if(part.some(b=>Math.abs(b.top-part[0].top)>1.5)){safe=false;break;}
          if(first<0||Math.abs(part[0].top-top)>1.5){
            if(first>=0 && !addRun(first,end)){safe=false;break;}
            first=index;
            top=part[0].top;
          }
          end=index+segment.length;
        }
        if(safe && first>=0) safe=addRun(first,end);
        if(first<0) safe=false;
      }
      const plain=text=>text.replace(/[\s\u200B-\u200D\uFEFF]/g,'');
      if(safe && runs.length && plain(runs.map(run=>run.text).join(''))===plain(block.textContent)) {
        block.dataset.bookletVector='true';
        vector.push(...runs);
      }
    }
    return vector;
  }

  function clearPageMargins(canvas) {
    // Some WebKit captures can stamp a fragment at the page origin. Remove
    // anything outside the intended layout before encoding the page image.
    const ctx=canvas.getContext('2d'), {width,height}=canvas;
    const x=Math.ceil(MARGIN_GUARD*width/WIDTH), y=Math.ceil(MARGIN_GUARD*height/HEIGHT);
    ctx.save();
    ctx.setTransform(1,0,0,1,0,0);
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation='source-over';
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,width,y);
    ctx.fillRect(0,y,x,height-y);
    ctx.fillRect(width-x,y,x,height-y);
    ctx.restore();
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
    const openType=await getOpenType();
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
        page.querySelectorAll('.pred-card-head .pill').forEach(pill=>{
          const label=document.createElement('span');
          label.append(...pill.childNodes);
          pill.append(label);
        });
        const vector=paintTextLayer(page,openType);
        const canvas = await window.html2canvas(page,{
          logging:false, scale:1.35, width:WIDTH, height:HEIGHT,
          windowWidth:window.innerWidth, windowHeight:window.innerHeight, scrollX:0, scrollY:0,
          backgroundColor:'#fff', useCORS:false, removeContainer:true,
          onclone: clone => {
            clone.querySelectorAll('[data-booklet-vector="true"], [data-booklet-vector="true"] *')
              .forEach(el=>el.style.setProperty('visibility','hidden','important'));
          }
        });
        try {
          clearPageMargins(canvas);
          images.push({...await compactImage(canvas),width:canvas.width,height:canvas.height,vector});
        } finally {
          canvas.width = canvas.height = 0;
        }
      }
      return encodePdf(images,openType);
    } finally {
      stage.remove();
    }
  }
  window.bookletPdf = {build};
})();
