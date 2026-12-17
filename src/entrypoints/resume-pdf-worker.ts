// 排 PDF 的后台线程。编译器和字体第一次用到才读，读一次一直留着。
import { createTypesetter, type CompilerModule } from '../resume-pdf/typeset';
import type { TypstDoc } from '../resume-pdf/doc';

export default defineUnlistedScript(() => {
  const open = async (file: string) => {
    const response = await fetch(`/typst/${file}`);
    if (!response.ok) throw new Error(`安装包里缺少 ${file}`);
    return response;
  };
  let typeset: ReturnType<typeof createTypesetter> | undefined;
  const load = async () => createTypesetter(await import(/* @vite-ignore */ new URL('/typst/compiler.mjs', self.location.href).href) as CompilerModule, open('compiler.wasm'),
    async (file) => new Uint8Array(await (await open(`fonts/${file}`)).arrayBuffer()));
  self.onmessage = async ({ data: { id, doc } }: MessageEvent<{ id: number; doc: TypstDoc }>) => {
    try {
      const pdf = (await (typeset ??= load()))(doc);
      self.postMessage({ id, pdf });
    } catch (error) {
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  };
});
