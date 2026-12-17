// 取出 npm 包里的 Typst 编译器外壳，把插件不允许的两处 new Function 换成固定的几个函数。打包（wxt.config.ts）和测试都用这一份。
// 升级编译器后对不上就报错，不悄悄跳过：照新版的写法核对 FIXED 里的几段代码，再改这里。怎么升级见 docs/tech.md。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const WASM_PATH = require.resolve('@myriaddreamin/typst-ts-web-compiler/wasm');

const SWAPS = [
  ['new Function(getStringFromWasm0(arg0, arg1))', 'fixedFunction(getStringFromWasm0(arg0, arg1))'],
  ['new Function(getStringFromWasm0(arg0, arg1), getStringFromWasm0(arg2, arg3))', "fixedFunction(getStringFromWasm0(arg0, arg1) + '=>' + getStringFromWasm0(arg2, arg3))"],
];
const FIXED = `
const FIXED = {
  'return 0': () => 0,
  'return true': () => true,
  'path=>return path': (path) => path,
  "throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()')": () => { throw new Error('没有设置读文件的方法'); },
  "throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()')": () => { throw new Error('没有设置下载包的方法'); },
};
function fixedFunction(code) {
  if (!Object.hasOwn(FIXED, code)) throw new Error('编译器要执行没见过的代码：' + code);
  return FIXED[code];
}
`;

/** 换掉以后的外壳代码。source 只给测试用 */
export function patchedCompiler(source = readFileSync(WASM_PATH.replace(/_bg\.wasm$/, '.mjs'), 'utf8')) {
  let out = source;
  for (const [from, to] of SWAPS) {
    if (out.split(from).length !== 2) throw new Error(`Typst 编译器换了写法，找不到要替换的代码（或不止一处）：${from}`);
    out = out.replace(from, () => to);
  }
  if (/new Function|\beval\(/.test(out)) throw new Error('Typst 编译器里还有插件不允许的写法：new Function 或 eval');
  return out + FIXED;
}
