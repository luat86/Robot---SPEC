import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

export type ContentBlock =
  | { type: 'section'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'checkbox'; checked: boolean; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] };

export const cleanText = (text: string) =>
  text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&plusmn;/gi, '±')
    .replace(/&le;/gi, '≤')
    .replace(/&ge;/gi, '≥')
    // Convert LaTeX commands to clean Unicode before stripping delimiters
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|textbf|textit)\{([^}]*)\}/g, '$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
    .replace(/\\leqslant|\\leq|\\le(?![a-zA-Z])/g, '≤')
    .replace(/\\geqslant|\\geq|\\ge(?![a-zA-Z])/g, '≥')
    .replace(/\\pm(?![a-zA-Z])/g, '±')
    .replace(/\\mp(?![a-zA-Z])/g, '∓')
    .replace(/\\times(?![a-zA-Z])/g, '×')
    .replace(/\\div(?![a-zA-Z])/g, '÷')
    .replace(/\\approx(?![a-zA-Z])/g, '≈')
    .replace(/\\neq|\\ne(?![a-zA-Z])/g, '≠')
    .replace(/\\sim(?![a-zA-Z])/g, '~')
    .replace(/\\cdot(?![a-zA-Z])/g, '·')
    .replace(/\\degree|\^\\circ|\\circ(?![a-zA-Z])/g, '°')
    .replace(/\\varnothing|\\emptyset|\\Phi|\\phi(?![a-zA-Z])/g, 'Ø')
    .replace(/\\alpha(?![a-zA-Z])/g, 'α')
    .replace(/\\beta(?![a-zA-Z])/g, 'β')
    .replace(/\\gamma(?![a-zA-Z])/g, 'γ')
    .replace(/\\Delta(?![a-zA-Z])/g, 'Δ')
    .replace(/\\mu(?![a-zA-Z])/g, 'μ')
    .replace(/\^\{?2\}?(?![0-9])/g, '²')
    .replace(/\^\{?3\}?(?![0-9])/g, '³')
    .replace(/\^\{?o\}?C\b/g, '°C')
    .replace(/_\{([^}]*)\}/g, '$1')
    .replace(/\^\{([^}]*)\}/g, '$1')
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\%/g, '%')
    .replace(/\\&/g, '&')
    .replace(/\\_/g, '_')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[\\{}]/g, '')
    // Clean Markdown formatting symbols
    .replace(/\*\*|__|~~|[*#`]/g, '')
    .replace(/(^|\s)_+|_+(?=\s|$|[.,;:])/g, '$1')
    .replace(/[•▪◦]/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

const isSeparatorLine = (line: string) => /^[-=_*:\s|]{3,}$/.test(line.trim());

const isRomanSectionHeading = (text: string) =>
  /^(?:PHẦN\s+)?(?:I{1,3}|IV|VI{0,3}|IX|X{1,3})(?:[\.\:\-\)]\s+|\s+[A-ZÀ-Ỹ])/i.test(text.trim());

const isRomanToken = (text: string) =>
  /^(?:PHẦN\s+)?(?:I{1,3}|IV|VI{0,3}|IX|X{1,3})[\.\:\-\)]?$/i.test(text.trim());

const parseRow = (rowStr: string) => {
  const cols = rowStr.split('|');
  if (cols.length > 0 && cols[0].trim() === '') cols.shift();
  if (cols.length > 0 && cols[cols.length - 1].trim() === '') cols.pop();
  return cols.map(cleanText);
};

// Detect if a table row is actually a section divider (e.g. | I. KIỂM TRA | | | | or | I | KIỂM TRA | | |)
const extractSectionFromTableRow = (row: string[]): string | null => {
  const nonEmpty = row.map((c, idx) => ({ c, idx })).filter((item) => item.c !== '' && item.c !== '-');
  if (nonEmpty.length === 0) return null;

  if (nonEmpty.length === 1 && row.length >= 2) {
    return nonEmpty[0].c;
  }

  if (
    nonEmpty.length === 2 &&
    row.length >= 3 &&
    nonEmpty[0].idx === 0 &&
    nonEmpty[1].idx === 1 &&
    isRomanToken(nonEmpty[0].c)
  ) {
    const prefix = nonEmpty[0].c.endsWith('.') ? nonEmpty[0].c : `${nonEmpty[0].c}.`;
    return `${prefix} ${nonEmpty[1].c}`;
  }

  return null;
};

export function parseMarkdownBlocks(content: string): ContentBlock[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ContentBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (!line || isSeparatorLine(line)) {
      i++;
      continue;
    }

    if (line.startsWith('|')) {
      const tableRows: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableRows.push(lines[i].trim());
        i++;
      }
      if (tableRows.length > 1) {
        const headers = parseRow(tableRows[0]).filter((h, idx, arr) => !(idx === arr.length - 1 && h === ''));
        const hasSeparator = Boolean(tableRows[1] && tableRows[1].replace(/[-|:\s]/g, '') === '');
        const dataStartIndex = hasSeparator ? 2 : 1;
        const rawRows = tableRows.slice(dataStartIndex).map(parseRow);

        let bufferedRows: string[][] = [];
        const flushTable = () => {
          if (headers.length > 0 && bufferedRows.length > 0) {
            blocks.push({ type: 'table', headers, rows: bufferedRows });
            bufferedRows = [];
          }
        };

        for (const r of rawRows) {
          if (r.every((c) => c === '' || c === '-')) continue;

          const sectionText = extractSectionFromTableRow(r);
          if (sectionText) {
            flushTable();
            blocks.push({ type: 'section', text: sectionText });
            continue;
          }

          // Normalize row column count to match headers
          const normalized = headers.map((_, colIdx) => r[colIdx] ?? '');
          bufferedRows.push(normalized);
        }
        flushTable();
      }
      continue;
    }

    if (line.startsWith('## ')) {
      const txt = cleanText(line);
      if (txt) blocks.push({ type: 'section', text: txt });
    } else if (line.startsWith('### ')) {
      const txt = cleanText(line);
      if (txt) blocks.push({ type: 'h3', text: txt });
    } else if (line.startsWith('# ')) {
      const txt = cleanText(line);
      if (txt) blocks.push({ type: 'section', text: txt });
    } else if (line.startsWith('- [ ]') || line.startsWith('- [x]') || line.startsWith('- [X]')) {
      const txt = cleanText(line.replace(/- \[[ xX]\] /, ''));
      if (txt) {
        blocks.push({
          type: 'checkbox',
          checked: line.toLowerCase().includes('[x]'),
          text: txt
        });
      }
    } else if (line.startsWith('* ') || line.startsWith('- ')) {
      const txt = cleanText(line.replace(/^[\*\-]\s/, ''));
      if (txt) {
        if (isRomanSectionHeading(txt)) {
          blocks.push({ type: 'section', text: txt });
        } else {
          blocks.push({ type: 'bullet', text: txt });
        }
      }
    } else {
      const txt = cleanText(line);
      if (txt) {
        if (isRomanSectionHeading(txt)) {
          blocks.push({ type: 'section', text: txt });
        } else {
          blocks.push({ type: 'paragraph', text: txt });
        }
      }
    }

    i++;
  }

  return blocks;
}

const renderBlock = (block: ContentBlock, key: string | number, isFirstOnPage = false) => {
  switch (block.type) {
    case 'table':
      return (
        <div key={key} className={`${isFirstOnPage ? 'mt-0' : 'mt-2'} mb-3.5 w-full`}>
          <table className="w-full border-collapse border border-black text-[9pt] table-auto">
            <thead>
              <tr className="bg-gray-100">
                {block.headers.map((h, idx) => (
                  <th
                    key={idx}
                    className={`p-1.5 text-left font-bold border border-black uppercase text-[8pt] tracking-tight break-words ${
                      idx === 0 && h.toUpperCase() === 'STT' ? 'w-[36px] text-center' : ''
                    }`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`p-1.5 border border-black align-top leading-[1.3] font-sans break-words ${
                        cIdx === 0 && block.headers[0]?.toUpperCase() === 'STT' ? 'text-center font-semibold' : ''
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'section':
      return (
        <h3
          key={key}
          className={`${isFirstOnPage ? 'mt-0' : 'mt-3.5'} mb-1.5 text-[10pt] font-bold uppercase text-black leading-snug`}
        >
          {block.text}
        </h3>
      );
    case 'h3':
      return (
        <h4
          key={key}
          className={`${isFirstOnPage ? 'mt-0' : 'mt-2.5'} mb-1 text-[9.5pt] font-bold italic text-black leading-snug`}
        >
          {block.text}
        </h4>
      );
    case 'checkbox':
      return (
        <div key={key} className="flex items-start gap-1.5 my-1 pl-1">
          <div
            className={`mt-0.5 w-2.5 h-2.5 rounded-sm border border-black flex-shrink-0 flex items-center justify-center ${
              block.checked ? 'bg-black text-white' : ''
            }`}
          >
            {block.checked && <Check size={8} strokeWidth={4} />}
          </div>
          <span className="text-[9.5pt] font-sans leading-[1.35] break-words">{block.text}</span>
        </div>
      );
    case 'bullet':
      return (
        <div key={key} className="flex items-start gap-1.5 my-0.5 pl-2">
          <div className="mt-1.5 w-1 h-1 bg-black rounded-full flex-shrink-0" />
          <span className="text-[9.5pt] font-sans leading-[1.35] break-words">{block.text}</span>
        </div>
      );
    case 'paragraph':
      return (
        <p key={key} className="text-[9.5pt] mb-2 text-justify leading-[1.35] font-sans break-words">
          {block.text}
        </p>
      );
  }
};

interface A4DocumentProps {
  content: string;
  title: string;
  docId: string;
  stamp?: string;
  projectName: string;
  projectCategory: string;
  pageRef?: (el: HTMLDivElement | null) => void;
}

const formatDate = (ts: number) => new Date(ts).toLocaleDateString('vi-VN');

export const A4Document = memo(({
  content,
  title,
  docId,
  stamp,
  projectName,
  projectCategory,
  pageRef
}: A4DocumentProps) => {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
  const [pages, setPages] = useState<ContentBlock[][]>(() => [blocks]);
  const [scale, setScale] = useState<number>(1);
  const [pagePxSize, setPagePxSize] = useState<{ width: number; height: number }>({
    width: 794,
    height: 1123,
  });

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const measureRootRef = useRef<HTMLDivElement | null>(null);
  const a4ProbeRef = useRef<HTMLDivElement | null>(null);
  const page1HeaderRef = useRef<HTMLDivElement | null>(null);
  const contHeaderRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLDivElement | null>(null);

  // Measure actual rendered mm->px size and scale down smoothly on mobile/tablet screens
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const updateScale = () => {
      const probe = a4ProbeRef.current;
      const w = probe ? probe.getBoundingClientRect().width : 794;
      const h = probe ? probe.getBoundingClientRect().height : 1123;
      const targetW = w > 100 ? w : 794;
      const targetH = h > 100 ? h : 1123;
      setPagePxSize({ width: targetW, height: targetH });

      const availableW = wrapper.getBoundingClientRect().width;
      if (availableW > 0 && availableW < targetW) {
        setScale(Math.max(0.32, availableW / targetW));
      } else {
        setScale(1);
      }
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(wrapper);
    window.addEventListener('orientationchange', updateScale);

    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', updateScale);
    };
  }, []);

  const formTitle = 'PHIẾU KIỂM TRA KỸ THUẬT';

  const docCode = `QAQC-${docId.substring(0, 5).toUpperCase()}`;
  const todayStr = useMemo(() => formatDate(Date.now()), []);

  const renderPage1Header = () => (
    <div className="flex-shrink-0 pb-3">
      {/* Khung tiêu đề ISO */}
      <table className="w-full border-collapse border-[1.5px] border-black mb-3 font-serif bg-white">
        <tbody>
          <tr>
            <td rowSpan={3} className="border-[1.5px] border-black w-[22%] text-center align-middle py-2 px-1">
              <div className="flex flex-col items-center justify-center">
                <div className="font-black text-2xl tracking-tighter leading-none mb-1">QC</div>
                <div className="text-[7.5px] font-sans font-bold uppercase tracking-widest text-gray-800 leading-tight mb-1.5">
                  ISO 9001:2015
                </div>
                <QRCodeSVG value={`QAQC-DOC-${docId}`} size={28} level="L" />
              </div>
            </td>
            <td rowSpan={3} className="border-[1.5px] border-black w-[53%] text-center align-middle p-2.5">
              <h1 className="text-[13.5pt] font-bold uppercase leading-snug">{formTitle}</h1>
            </td>
            <td className="border-[1.5px] border-black w-[25%] p-1 px-2 text-[8pt] font-bold">
              Mã số: {docCode}
            </td>
          </tr>
          <tr>
            <td className="border-[1.5px] border-black p-1 px-2 text-[8pt]">
              Lần ban hành: 01
            </td>
          </tr>
          <tr>
            <td className="border-[1.5px] border-black p-1 px-2 text-[8pt]">
              Ngày BH: {todayStr}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Bảng thông tin Dự Án (không kẻ ô, bỏ mục Công tác) */}
      <table className="w-full text-[10pt] font-bold text-left border-none font-serif">
        <tbody>
          <tr>
            <td className="w-[15%] py-1 uppercase align-bottom border-none">DỰ ÁN:</td>
            <td className="w-[85%] py-1 border-b-[1.5px] border-dotted border-slate-400 align-bottom uppercase">
              {projectName || <>&nbsp;</>}
            </td>
          </tr>
          <tr>
            <td className="w-[15%] py-1 uppercase align-bottom border-none">HẠNG MỤC:</td>
            <td className="w-[85%] py-1 border-b-[1.5px] border-dotted border-slate-400 align-bottom uppercase">
              {projectCategory || <>&nbsp;</>}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  const renderContHeader = () => (
    <div className="flex-shrink-0 pb-3">
      <table className="w-full border-collapse border border-black font-serif bg-white text-[8.5pt]">
        <tbody>
          <tr>
            <td className="border border-black px-2 py-1.5 w-[18%] font-black uppercase text-center">
              QC • ISO 9001
            </td>
            <td className="border border-black px-2 py-1.5 w-[57%] font-bold uppercase text-center">
              {formTitle}
            </td>
            <td className="border border-black px-2 py-1.5 w-[25%] font-bold text-right">
              Mã số: {docCode}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  const renderFooter = (pageNum: number, totalPages: number) => (
    <div className="flex-shrink-0 pt-2 mt-2 border-t border-gray-300 flex justify-between items-center text-[7.5pt] text-gray-500 font-sans uppercase bg-white">
      <span>Tài liệu kỹ thuật / Lưu hành nội bộ</span>
      <span>Tiêu chuẩn ISO 9001:2015 • Trang {pageNum}/{totalPages}</span>
    </div>
  );

  useLayoutEffect(() => {
    let cancelled = false;

    const paginate = () => {
      if (cancelled) return;
      const root = measureRootRef.current;
      const probe = a4ProbeRef.current;
      const p1Header = page1HeaderRef.current;
      const cHeader = contHeaderRef.current;
      const footer = footerRef.current;

      if (!root || !probe || !p1Header || !cHeader || !footer) {
        setPages([blocks]);
        return;
      }

      const probeRect = probe.getBoundingClientRect();
      const probeStyle = window.getComputedStyle(probe);
      const padTop = parseFloat(probeStyle.paddingTop) || 0;
      const padBottom = parseFloat(probeStyle.paddingBottom) || 0;
      const innerPageHeight = probeRect.height - padTop - padBottom;

      const p1HeaderH = p1Header.getBoundingClientRect().height;
      const contHeaderH = cHeader.getBoundingClientRect().height;
      const footerStyle = window.getComputedStyle(footer);
      const footerH = footer.getBoundingClientRect().height + (parseFloat(footerStyle.marginTop) || 8);

      const SAFETY_BUFFER = 20;
      const maxBodyP1 = Math.max(120, innerPageHeight - p1HeaderH - footerH - SAFETY_BUFFER);
      const maxBodyCont = Math.max(180, innerPageHeight - contHeaderH - footerH - SAFETY_BUFFER);

      const paginated: ContentBlock[][] = [];
      let currentPage: ContentBlock[] = [];
      let currentHeight = 0;

      const getMaxForCurrent = () => (paginated.length === 0 ? maxBodyP1 : maxBodyCont);

      const startNewPage = () => {
        paginated.push(currentPage);
        currentPage = [];
        currentHeight = 0;
      };

      const outerHeight = (el: HTMLElement | null, isFirstOnPage: boolean) => {
        if (!el) return 0;
        const inner = el.firstElementChild as HTMLElement | null;
        const target = inner || el;
        const style = window.getComputedStyle(target);
        const mt = isFirstOnPage ? 0 : (parseFloat(style.marginTop) || 0);
        const mb = parseFloat(style.marginBottom) || 0;
        return target.getBoundingClientRect().height + mt + mb;
      };

      for (let idx = 0; idx < blocks.length; idx++) {
        const block = blocks[idx];
        const isFirstOnPage = currentPage.length === 0;

        if (block.type === 'table') {
          const tableWrapEl = root.querySelector(`[data-block-idx="${idx}"]`) as HTMLElement | null;
          const innerTableWrap = tableWrapEl?.firstElementChild as HTMLElement | null;
          const headEl = root.querySelector(`[data-table-head="${idx}"]`) as HTMLElement | null;
          const tableStyle = innerTableWrap ? window.getComputedStyle(innerTableWrap) : null;
          const mt = isFirstOnPage ? 0 : (parseFloat(tableStyle?.marginTop || '0') || 8);
          const mb = parseFloat(tableStyle?.marginBottom || '0') || 14;
          const tableMargins = mt + mb;
          const headH = headEl ? headEl.getBoundingClientRect().height + 2 : 28;

          const firstRowEl = root.querySelector(`[data-table-row="${idx}-0"]`) as HTMLElement | null;
          const firstRowH = firstRowEl ? firstRowEl.getBoundingClientRect().height : 24;

          if (
            currentPage.length > 0 &&
            currentHeight + tableMargins + headH + firstRowH > getMaxForCurrent()
          ) {
            startNewPage();
          }

          let sliceRows: string[][] = [];
          let sliceHeight = (currentPage.length === 0 ? mb : tableMargins) + headH;

          for (let rIdx = 0; rIdx < block.rows.length; rIdx++) {
            const rowEl = root.querySelector(`[data-table-row="${idx}-${rIdx}"]`) as HTMLElement | null;
            const rowH = rowEl ? rowEl.getBoundingClientRect().height : 24;

            const fitsOnPage = currentHeight + sliceHeight + rowH <= getMaxForCurrent();

            if (!fitsOnPage && (sliceRows.length > 0 || currentPage.length > 0)) {
              if (sliceRows.length > 0) {
                currentPage.push({ type: 'table', headers: block.headers, rows: sliceRows });
                sliceRows = [];
              }
              startNewPage();
              sliceHeight = mb + headH;
            }

            sliceRows.push(block.rows[rIdx]);
            sliceHeight += rowH;
          }

          if (sliceRows.length > 0) {
            currentPage.push({ type: 'table', headers: block.headers, rows: sliceRows });
            currentHeight += sliceHeight;
          }
          continue;
        }

        const el = root.querySelector(`[data-block-idx="${idx}"]`) as HTMLElement | null;
        const h = outerHeight(el, isFirstOnPage);

        // Prevent orphan headings (section/h3 alone at the bottom of a page)
        let neededHeight = h;
        if ((block.type === 'section' || block.type === 'h3') && idx + 1 < blocks.length) {
          const nextEl = root.querySelector(`[data-block-idx="${idx + 1}"]`) as HTMLElement | null;
          const nextBlock = blocks[idx + 1];
          if (nextBlock.type === 'table') {
            const headEl = root.querySelector(`[data-table-head="${idx + 1}"]`) as HTMLElement | null;
            const firstRowEl = root.querySelector(`[data-table-row="${idx + 1}-0"]`) as HTMLElement | null;
            neededHeight += (headEl?.getBoundingClientRect().height || 28) + (firstRowEl?.getBoundingClientRect().height || 24) + 22;
          } else {
            neededHeight += outerHeight(nextEl, false);
          }
        }

        if (currentPage.length > 0 && currentHeight + neededHeight > getMaxForCurrent()) {
          startNewPage();
        }

        currentPage.push(block);
        currentHeight += currentPage.length === 1 ? outerHeight(el, true) : h;
      }

      if (currentPage.length > 0 || paginated.length === 0) {
        paginated.push(currentPage);
      }

      setPages(paginated);
    };

    paginate();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) paginate();
      });
    }

    return () => {
      cancelled = true;
    };
  }, [blocks, title, projectName, projectCategory]);

  const totalPages = pages.length;

  const setMergedRef = (el: HTMLDivElement | null) => {
    wrapperRef.current = el;
    if (pageRef) pageRef(el);
  };

  const scaledWidth = Math.round(pagePxSize.width * scale);
  const scaledHeight = Math.round(pagePxSize.height * scale);

  return (
    <div ref={setMergedRef} className="a4-doc-wrapper relative w-full">
      {/* Hidden Measurement Layer matching flex layout */}
      <div
        aria-hidden="true"
        className="no-print pointer-events-none fixed left-[-99999px] top-0 opacity-0"
      >
        <div
          ref={a4ProbeRef}
          className="a4-page bg-white"
          style={{ width: '210mm', height: '297mm', padding: '12mm 14mm', boxSizing: 'border-box' }}
        />
        <div
          ref={measureRootRef}
          className="font-serif text-[10pt] leading-tight text-black bg-white flex flex-col"
          style={{ width: '210mm', padding: '12mm 14mm', boxSizing: 'border-box' }}
        >
          <div ref={page1HeaderRef} className="flex-shrink-0">{renderPage1Header()}</div>
          <div ref={contHeaderRef} className="flex-shrink-0">{renderContHeader()}</div>
          <div className="flex flex-col">
            {blocks.map((block, idx) => {
              if (block.type === 'table') {
                return (
                  <div key={idx} data-block-idx={idx}>
                    <div className="mt-2 mb-3.5 w-full">
                      <table className="w-full border-collapse border border-black text-[9pt] table-auto">
                        <thead data-table-head={idx}>
                          <tr className="bg-gray-100">
                            {block.headers.map((h, hIdx) => (
                              <th
                                key={hIdx}
                                className={`p-1.5 text-left font-bold border border-black uppercase text-[8pt] tracking-tight break-words ${
                                  hIdx === 0 && h.toUpperCase() === 'STT' ? 'w-[36px] text-center' : ''
                                }`}
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {block.rows.map((row, rIdx) => (
                            <tr key={rIdx} data-table-row={`${idx}-${rIdx}`}>
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className={`p-1.5 border border-black align-top leading-[1.3] font-sans break-words ${
                                    cIdx === 0 && block.headers[0]?.toUpperCase() === 'STT' ? 'text-center font-semibold' : ''
                                  }`}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              }
              return (
                <div key={idx} data-block-idx={idx} className="flex flex-col">
                  {renderBlock(block, idx, false)}
                </div>
              );
            })}
          </div>
          <div ref={footerRef} className="flex-shrink-0">{renderFooter(1, 1)}</div>
        </div>
      </div>

      {/* Rendered Discrete A4 Pages */}
      {pages.map((pageBlocks, pIdx) => (
        <div key={pIdx} className="mb-4 sm:mb-5 print:mb-0">
          <div className="no-print flex items-center justify-between px-1 mb-1 text-[10px] font-semibold text-slate-500">
            <span>Trang A4 {pIdx + 1}/{totalPages}</span>
            <span className="tabular-nums">
              210×297mm{scale < 0.99 ? ` · ${Math.round(scale * 100)}%` : ''}
            </span>
          </div>
          <div
            className="a4-scale-viewport mx-auto overflow-hidden shadow-lg sm:shadow-xl border border-gray-300 bg-white print:shadow-none print:border-0"
            style={{
              width: scale < 1 ? `${scaledWidth}px` : `${pagePxSize.width}px`,
              height: scale < 1 ? `${scaledHeight}px` : `${pagePxSize.height}px`,
              maxWidth: '100%',
            }}
          >
            <div
              className="a4-scale-inner origin-top-left"
              style={{
                width: `${pagePxSize.width}px`,
                transform: scale < 1 ? `scale(${scale})` : 'none',
              }}
            >
              <div className="a4-page a4-container bg-white relative overflow-hidden flex flex-col justify-between">
                {/* Top Header + Non-overlapping Body */}
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  {pIdx === 0 ? renderPage1Header() : renderContHeader()}

                  <article className="text-black font-serif text-[10pt] leading-tight relative flex-1 min-h-0 overflow-hidden">
                    <div className="content-area flex flex-col">
                      {pageBlocks.map((b, bIdx) => renderBlock(b, `${pIdx}-${bIdx}`, bIdx === 0))}
                    </div>

                    {/* Stamp Overlay */}
                    {stamp && (
                      <div className="absolute bottom-3 right-3 z-20 pointer-events-none select-none opacity-85">
                        <div
                          className={`border-4 rounded-xl px-6 py-2.5 font-black text-xl tracking-[0.2em] uppercase rotate-[-12deg] shadow-md flex flex-col items-center justify-center ${
                            stamp === 'APPROVED'
                              ? 'border-emerald-600 text-emerald-600 bg-emerald-50/10'
                              : 'border-blue-600 text-blue-600 bg-blue-50/10'
                          }`}
                        >
                          <span>{stamp === 'APPROVED' ? 'ĐÃ PHÊ DUYỆT' : 'ĐÃ KIỂM TRA'}</span>
                          <span className="text-[8px] font-mono font-bold mt-0.5 tracking-wider opacity-90">
                            QA/QC DEPT • {todayStr}
                          </span>
                        </div>
                      </div>
                    )}
                  </article>
                </div>

                {/* Pinned Bottom Footer */}
                {renderFooter(pIdx + 1, totalPages)}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
});
