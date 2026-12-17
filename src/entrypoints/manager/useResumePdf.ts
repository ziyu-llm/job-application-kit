import { useEffect, useRef } from 'react';
import { printable, type PaperDoc } from '../../contracts';
import { createResumePrinter, type ResumePdf } from '../../resume-pdf';

export type Printer = ReturnType<typeof createResumePrinter>;
/** 排 PDF。同一份内容只排一次，所以预览、保存、导出拿到的是同一个文件；第一次用到才加载编译器 */
export function useResumePdf(start: () => Printer = createResumePrinter): (doc: PaperDoc) => Promise<ResumePdf> {
  const printer = useRef<Printer>(undefined); const last = useRef<{ key: string; pdf: Promise<ResumePdf> }>(undefined);
  useEffect(() => () => { printer.current?.close(); printer.current = undefined; last.current = undefined; }, []);
  return doc => {
    const resume = printable(doc); const key = JSON.stringify(resume);
    if (last.current?.key === key) return last.current.pdf;
    const pdf = (printer.current ??= start()).print(resume); last.current = { key, pdf };
    pdf.catch(() => { if (last.current?.pdf === pdf) last.current = undefined; });
    return pdf;
  };
}
