// 交接单的公共部分：语言、校验结果，以及一个只支持 structured outputs 子集的 JSON Schema 校验器。
// 归属：Claude。其他模块只读；要改请在群里 @ Claude。

export type Lang = 'zh' | 'en';
export const LANGS: readonly Lang[] = ['zh', 'en'];

export interface ValidationResult {
  ok: boolean;
  /** 每条错误形如 `$.items[0].status: 应为 "hit" | "gap" 之一` */
  errors: string[];
}

/**
 * structured outputs 支持的 JSON Schema 子集（见 Claude API 文档「JSON Schema Limitations」）：
 * 不用 minLength / minimum / 递归；所有 object 都要 additionalProperties: false。
 * 「至少 1 条」这类约束写在各自的语义校验函数里，不写进 schema。
 */
export interface JsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: false;
  items?: JsonSchema;
  enum?: readonly (string | number | boolean | null)[];
  anyOf?: readonly JsonSchema[];
}

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number' && Number.isInteger(v)) return 'integer';
  return typeof v;
}

/** 按 schema 校验一个值，返回错误列表（空数组 = 通过）。 */
export function validateSchema(schema: JsonSchema, value: unknown, path = '$'): string[] {
  if (schema.anyOf) {
    const branches = schema.anyOf.map((s) => validateSchema(s, value, path));
    return branches.some((e) => e.length === 0) ? [] : [`${path}: 不符合任何一种允许的格式`];
  }
  if (schema.enum && !schema.enum.includes(value as never)) {
    return [`${path}: 应为 ${schema.enum.map((e) => JSON.stringify(e)).join(' | ')} 之一`];
  }
  if (schema.type) {
    const actual = typeOf(value);
    const okType =
      actual === schema.type || (schema.type === 'number' && actual === 'integer');
    if (!okType) return [`${path}: 应为 ${schema.type}，实际是 ${actual}`];
  }
  const errors: string[] = [];
  if (schema.type === 'object' && schema.properties) {
    const obj = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (!(key in obj)) errors.push(`${path}.${key}: 缺少必填字段`);
    }
    for (const [key, v] of Object.entries(obj)) {
      const sub = schema.properties[key];
      if (!sub) {
        if (schema.additionalProperties === false) errors.push(`${path}.${key}: 不允许的字段`);
        continue;
      }
      errors.push(...validateSchema(sub, v, `${path}.${key}`));
    }
  }
  if (schema.type === 'array' && schema.items) {
    (value as unknown[]).forEach((item, i) => {
      errors.push(...validateSchema(schema.items!, item, `${path}[${i}]`));
    });
  }
  return errors;
}

export function result(errors: string[]): ValidationResult {
  return { ok: errors.length === 0, errors };
}
