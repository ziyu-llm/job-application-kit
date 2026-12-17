// 用 Typst 把简历排成 PDF。编译器、字体从哪读由外面给：插件里是安装包，测试里是文件。
import template from './resume.typ?raw';
import type { TypstDoc } from './doc';

export const FONT_FILES = ['NewCM10-Regular', 'NewCM10-Bold', 'NewCM10-Italic', 'NotoSerifSC-Regular', 'NotoSerifSC-Bold'].map((name) => `${name}.otf`);

interface Compiler {
  add_source(path: string, text: string): void;
  map_shadow(path: string, data: Uint8Array): void;
  compile(main: string, inputs: string[][] | undefined, format: string, diagnostics: number): Uint8Array | { result?: Uint8Array; diagnostics?: unknown };
}
/** 编译器外壳里用到的几样，见 @myriaddreamin/typst-ts-web-compiler */
export interface CompilerModule {
  default(options: { module_or_path: unknown }): Promise<unknown>;
  TypstCompilerBuilder: new () => { set_dummy_access_model(): void; add_raw_font(data: Uint8Array): Promise<void>; build(): Promise<Compiler> };
}

export async function createTypesetter(module: CompilerModule, wasm: unknown, font: (file: string) => Promise<Uint8Array>): Promise<(doc: TypstDoc) => Uint8Array> {
  const [fonts] = await Promise.all([Promise.all(FONT_FILES.map(font)), module.default({ module_or_path: wasm })]);
  const builder = new module.TypstCompilerBuilder();
  builder.set_dummy_access_model();
  for (const data of fonts) await builder.add_raw_font(data);
  const compiler = await builder.build();
  compiler.add_source('/resume.typ', template);
  return (doc) => {
    compiler.map_shadow('/doc.json', new TextEncoder().encode(JSON.stringify(doc)));
    const made = compiler.compile('/resume.typ', undefined, 'pdf', 1);
    const pdf = made instanceof Uint8Array ? made : made?.result;
    if (!pdf) throw new Error(`简历排版失败：${JSON.stringify((made as { diagnostics?: unknown })?.diagnostics ?? made).slice(0, 300)}`);
    return pdf;
  };
}
