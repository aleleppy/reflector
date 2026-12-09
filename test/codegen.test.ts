import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { fileURLToPath } from "node:url";

import { Reflector } from "../src/core/Reflector.js";
import type { OpenAPIObject } from "../src/types/open-api-spec.interface.js";
import type { ReflectorConfig } from "../src/core/config/ReflectorConfig.js";
import type { FieldConfigs } from "../src/types/types.js";
import { createFieldConfigs } from "../src/core/config/FieldConfigs.js";

const here = path.dirname(fileURLToPath(import.meta.url));

interface Output {
  rel: string;
  content: string;
}

async function runFixture(
  name: string,
  opts: { experimentalFeatures?: boolean; config?: Partial<ReflectorConfig>; fieldConfigs?: FieldConfigs } = {},
): Promise<Output[]> {
  const fixtureDir = path.join(here, "fixtures", name);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `reflector-${name}-`));
  const originalCwd = process.cwd();
  process.chdir(tempDir);

  try {
    const doc = JSON.parse(fs.readFileSync(path.join(fixtureDir, "openapi.json"), "utf8")) as OpenAPIObject;

    const r = new Reflector({
      components: doc.components!,
      paths: doc.paths,
      fieldConfigs: opts.fieldConfigs ?? createFieldConfigs([]),
      typeImports: new Map(),
      apiImport: "$lib/api",
      experimentalFeatures: opts.experimentalFeatures,
      config: opts.config,
    });
    await r.build();

    const generatedRoot = path.join(tempDir, "src/reflector");
    return collect(generatedRoot, generatedRoot);
  } finally {
    process.chdir(originalCwd);
  }
}

describe("codegen — minimal fixture", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/minimal");

  beforeAll(async () => {
    outputs = await runFixture("minimal");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("forwards query parameters on DELETE requests", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("user.module.svelte.ts"));
    expect(moduleFile).toBeDefined();
    expect(moduleFile!.content).toMatch(
      /api\.delete<null, unknown>\(\{\s*endpoint,\s*queryData:\s*\{\s*replacementId\s*\}/,
    );
  });

  it("reset() returns every schema to the pristine state (empty values + untouched)", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith("user.schema.svelte.ts"));
    expect(schemaFile).toBeDefined();
    const content = schemaFile!.content;
    const resets = [...content.matchAll(/reset\(\): void \{[\s\S]*?\n  \}/g)].map((m) => m[0]);

    expect(resets.length).toBeGreaterThan(0);
    for (const reset of resets) expect(reset).toContain("untouchForm(this);");
    expect(content).toMatch(/import \{[^}]*\buntouchForm\b[^}]*\} from "\$reflector\/reflector\.svelte"/);
  });
});

describe("codegen — colliding-routes fixture", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/colliding-routes");

  beforeAll(async () => {
    outputs = await runFixture("colliding-routes");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("produces unique identifiers for colliding HTTP verbs", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("package-tenant.module.svelte.ts"));
    expect(moduleFile).toBeDefined();
    const content = moduleFile!.content;

    // Method names for the two `list` operations must be disambiguated
    expect(content).toMatch(/_listAllPackages\s*\(/);
    expect(content).toMatch(/_listAllControllers\s*\(/);

    // State fields for the two lists must be unique
    expect(content).toMatch(/\blistPackages\s*=\s*\$state/);
    expect(content).toMatch(/\blistControllers\s*=\s*\$state/);

    // _findOne must also be disambiguated between package and controller
    expect(content).toMatch(/_findOnePackage\s*\(/);
    expect(content).toMatch(/_findOneController\s*\(/);

    // And there should be no remaining plain `_listAll(` / `_findOne(` definitions
    expect(content).not.toMatch(/_listAll\s*\(/);
    expect(content).not.toMatch(/_findOne\s*\(/);
  });

  it("declares exactly one loading and paths field in the abstract class", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("package-tenant.module.svelte.ts"));
    expect(moduleFile).toBeDefined();
    const content = moduleFile!.content;

    const classBody = content.split("export abstract class")[1] ?? "";
    const loadingDecls = classBody.match(/\bloading\s*=\s*\$state/g) ?? [];
    expect(loadingDecls.length).toBe(1);
  });
});

describe("codegen — sibling-lists fixture (two list-typed methods, different names)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/sibling-lists");

  beforeAll(async () => {
    outputs = await runFixture("sibling-lists");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("disambiguates list state fields even when method names differ", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("ai-chat-tenant.module.svelte.ts"));
    expect(moduleFile).toBeDefined();
    const content = moduleFile!.content;
    const classBody = content.split("export abstract class")[1] ?? "";

    // Two distinct list state fields, both within the class body.
    const listDecls = [...classBody.matchAll(/\blist\w*\s*=\s*\$state</g)].map((m) => m[0]);
    expect(listDecls.length).toBe(2);
    // No two list declarations should have the same identifier.
    const listIdents = listDecls.map((d) => d.match(/\blist\w*/)![0]);
    expect(new Set(listIdents).size).toBe(2);

    // The method names are already unique, so they MUST NOT be renamed.
    expect(content).toMatch(/_listAll\s*\(/);
    expect(content).toMatch(/_getMessages\s*\(/);

    // Two bundled* and two clear* methods must also be unique.
    const bundledDecls = [...classBody.matchAll(/\bbundled\w+\s*=\s*\$derived/g)].map((m) => m[0]);
    expect(bundledDecls.length).toBe(2);
    expect(new Set(bundledDecls.map((d) => d.match(/\bbundled\w+/)![0])).size).toBe(2);

    const clearDecls = [...classBody.matchAll(/protected\s+clearList\w*\s*\(/g)].map((m) => m[0]);
    expect(clearDecls.length).toBe(2);
    expect(new Set(clearDecls.map((d) => d.match(/clearList\w*/)![0])).size).toBe(2);
  });

  it("guards each list field with its own run id so a superseded call never writes it", () => {
    const content = outputs.find((o) => o.rel.endsWith("ai-chat-tenant.module.svelte.ts"))!.content;

    for (const field of ["listAiChats", "listMessages"]) {
      const counter = `this.#${field}RunId`;
      expect(content).toContain(`#${field}RunId = 0;`);

      const run = content.slice(content.indexOf(`++${counter}`));
      const body = run.slice(0, run.indexOf("finally"));
      const staleReturn = body.indexOf(`if (thisRun !== ${counter})`);
      expect(staleReturn).toBeGreaterThan(-1);
      expect(staleReturn).toBeLessThan(body.indexOf(`this.${field} = fetched`));
      expect(body).toMatch(new RegExp(`if \\(thisRun !== this\\.#${field}RunId\\)\\s*return \\{ ok: false, error: parsedError \\};\\s*await onError`));
      expect(run).toMatch(new RegExp(`finally \\{\\s*if \\(thisRun === this\\.#${field}RunId\\) this\\.loading = false;`));
    }
  });
});

describe("codegen — paginated responses select the data array for static from()", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/paginated-response-arrays");

  beforeAll(async () => {
    outputs = await runFixture("paginated-response-arrays");
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("uses data for a paginated response with no auxiliary arrays", () => {
    const schema = outputs.find((o) => o.rel.endsWith("dashboard.schema.svelte.ts"))!.content;
    const simple = schema.split("export class SimplePurchaseResponse")[1]!.split("export interface")[0]!;

    expect(simple).toMatch(/static from\(data: PurchaseResInterface\[\]\)/);
    expect(simple).toMatch(/data\.map\(\(obj\) => new PurchaseRes\(\{ data: obj \}\)\)/);
  });

  it("does not let auxiliary arrays overwrite the data array selection", () => {
    const schema = outputs.find((o) => o.rel.endsWith("dashboard.schema.svelte.ts"))!.content;
    const rich = schema.split("export class CustomerDashboardResponse")[1]!.split("export interface")[0]!;

    expect(rich).toMatch(/static from\(data: PurchaseResInterface\[\]\)/);
    expect(rich).toMatch(/data\.map\(\(obj\) => new PurchaseRes\(\{ data: obj \}\)\)/);
    expect(rich).not.toMatch(/static from\(data: (FavoriteProductRes|PaymentMethodShareRes)Interface\[\]\)/);
  });

  it("keeps the API integration calling Response.from(response.data)", () => {
    const module = outputs.find((o) => o.rel.endsWith("dashboard.module.svelte.ts"))!.content;

    expect(module).toMatch(/SimplePurchaseResponse\.from\(\s*response\.data,?\s*\)/);
    expect(module).toMatch(/CustomerDashboardResponse\.from\(\s*response\.data,?\s*\)/);
  });
});

describe("codegen — optional-array-bundle fixture (optional/nullable arrays of refs)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/optional-array-bundle");

  beforeAll(async () => {
    outputs = await runFixture("optional-array-bundle");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  // Recorta o corpo de uma classe gerada (de `export class X {` até a próxima
  // `export class ` ou o fim) para asserir bundle() request vs response isoladamente.
  const classBlock = (content: string, name: string): string => {
    const start = content.indexOf(`export class ${name} {`);
    expect(start, `class ${name} não encontrada`).toBeGreaterThanOrEqual(0);
    const next = content.indexOf("export class ", start + 1);
    return next === -1 ? content.slice(start) : content.slice(start, next);
  };

  it("response schema: emits null/undefined-safe bundle() for optional and nullable array fields", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith("package.schema.svelte.ts"));
    expect(schemaFile).toBeDefined();
    // PackageView é o response DTO → bundle() via bundleStrict, com os guards por campo.
    const view = classBlock(schemaFile!.content, "PackageView");

    // required, non-nullable: plain .map (no guard needed)
    expect(view).toMatch(/requiredItems:\s*this\.requiredItems\.map\(\(obj\) => obj\.bundle\(\)\)/);

    // optional, non-nullable: ?.map (undefined-safe)
    expect(view).toMatch(/optionalItems:\s*this\.optionalItems\?\.map\(\(obj\) => obj\.bundle\(\)\)/);

    // required, nullable: == null guard preserves null (prettier may wrap across lines)
    expect(view).toMatch(
      /nullableItems:\s*this\.nullableItems\s*==\s*null\s*\?\s*this\.nullableItems\s*:\s*this\.nullableItems\.map\(\(obj\) => obj\.bundle\(\)\)/,
    );

    // optional + nullable: == null guard catches both null and undefined
    expect(view).toMatch(
      /optionalNullableItems:\s*this\.optionalNullableItems\s*==\s*null\s*\?\s*this\.optionalNullableItems\s*:\s*this\.optionalNullableItems\.map\(\(obj\) => obj\.bundle\(\)\)/,
    );

    // primitive arrays unchanged: no .map call in bundle
    expect(view).toMatch(/tags:\s*this\.tags[,}\s]/);
    expect(view).not.toMatch(/tags:\s*this\.tags\?\.map/);
  });

  it("request DTO: bundle() serializa via bundleInputs a partir das instâncias (refs cruas)", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith("package.schema.svelte.ts"));
    expect(schemaFile).toBeDefined();
    const content = schemaFile!.content;
    // BatchCreatePackageDto é o request body → request mode → bundleInputs.
    const dto = classBlock(content, "BatchCreatePackageDto");

    // serializa a partir dos BuildedInput/instâncias, não do .value extraído
    expect(dto).toMatch(/return bundleInputs\(\{/);
    expect(dto).not.toMatch(/return bundleStrict\(/);

    // toda prop passa a instância crua — a segurança null/undefined/array é do runtime
    // (bundleInputs + genericArrayBundler), não mais guards por campo no string gerado
    expect(dto).toMatch(/requiredItems:\s*this\.requiredItems[,}\s]/);
    expect(dto).toMatch(/optionalItems:\s*this\.optionalItems[,}\s]/);
    expect(dto).toMatch(/nullableItems:\s*this\.nullableItems[,}\s]/);
    expect(dto).toMatch(/optionalNullableItems:\s*this\.optionalNullableItems[,}\s]/);
    expect(dto).toMatch(/tags:\s*this\.tags[,}\s]/);
    expect(dto).not.toMatch(/\.map\(\(obj\) => obj\.bundle\(\)\)/);

    // o file importa bundleInputs (request) E bundleStrict (PackageView response)
    expect(content).toMatch(
      /import \{[^}]*\bbundleInputs\b[^}]*\} from "\$reflector\/reflector\.svelte"/,
    );
    expect(content).toMatch(
      /import \{[^}]*\bbundleStrict\b[^}]*\} from "\$reflector\/reflector\.svelte"/,
    );
  });
});

describe("codegen — query-array-and-bad-enum fixture", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/query-array-and-bad-enum");

  beforeAll(async () => {
    outputs = await runFixture("query-array-and-bad-enum");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("string[] query declares EnumQueryBuilder<string>, not QueryBuilder", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith(".module.svelte.ts"))!;
    expect(moduleFile).toBeDefined();
    expect(moduleFile.content).toMatch(
      /readonly categoriesIds\s*=\s*new EnumQueryBuilder<string>\(/,
    );
    expect(moduleFile.content).toMatch(
      /categoriesIds:\s*this\.categoriesIds\?\.values/,
    );
  });

  it("number[] query uses number generic, not string", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith(".module.svelte.ts"))!;
    expect(moduleFile.content).toMatch(
      /readonly pageNumbers\s*=\s*new EnumQueryBuilder<number>\(/,
    );
  });

  it("never imports TS primitives (string/number/boolean) as enums from $reflector/enums", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith(".module.svelte.ts"))!;
    const enumImport = moduleFile.content.match(
      /import\s*\{([^}]+)\}\s*from\s*["']\$reflector\/enums["']/,
    );
    if (enumImport) {
      const names = enumImport[1]!.split(",").map((s) => s.trim());
      for (const n of names) {
        expect(n).not.toMatch(/^(string|number|integer|boolean)$/);
      }
    }
  });

  it("primitive-enum field falls back to plain QueryBuilder (no fake enum)", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith(".module.svelte.ts"))!;
    expect(moduleFile.content).toMatch(/readonly badField\s*=\s*new QueryBuilder\(/);

    const enumsFile = outputs.find((o) => o.rel === "enums.ts")!;
    // O valor 'string' não pode aparecer como literal de enum gerado
    expect(enumsFile.content).not.toMatch(/=\s*\[\s*['"]string['"]\s*\]\s*as const/);
  });

  it("enum array (statuses) still works — uses ENUM_* generic", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith(".module.svelte.ts"))!;
    expect(moduleFile.content).toMatch(
      /readonly statuses\s*=\s*new EnumQueryBuilder<ENUM_\w+>\(/,
    );
    expect(moduleFile.content).toMatch(/statuses:\s*this\.statuses\?\.values/);
  });
});

describe("codegen — nested-objects fixture (inline objects & arrays-of-object)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/nested-objects");

  beforeAll(async () => {
    outputs = await runFixture("nested-objects");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("types an inline array-of-object as a generated child class, not string[]", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!;
    expect(schemaFile).toBeDefined();
    const content = schemaFile.content;

    // The bug: inline array-of-object degraded to string[].
    expect(content).not.toMatch(/calendario\??\s*=\s*\$state<string\[\]/);
    // Fixed: typed as a child class array.
    expect(content).toMatch(/calendario\??\s*=\s*\$state<CalendarController_getResponseCalendario\[\]/);
    // Child class exists with the object's own fields.
    expect(content).toMatch(/class CalendarController_getResponseCalendario\b/);
    expect(content).toMatch(/\bdataIso\b/);
  });

  it("keeps an inline nested object as an ObjectProp instead of dropping it", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!;
    const content = schemaFile.content;

    // The bug: inline object field silently dropped.
    expect(content).toMatch(/empresa\??\s*=\s*\$state<CalendarController_getResponseEmpresa/);
    expect(content).toMatch(/class CalendarController_getResponseEmpresa\b/);
    expect(content).toMatch(/\bcnpj\b/);
  });

  it("does not regress arrays of $ref or primitive arrays", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!;
    const content = schemaFile.content;

    // Array of $ref still resolves to the referenced class.
    expect(content).toMatch(/refItems\??\s*=\s*\$state<RefItem\[\]/);
    // Primitive array stays string[].
    expect(content).toMatch(/tags\??\s*=\s*\$state<string\[\]/);
  });
});

describe("codegen — nested-optional fixture (sub-DTO optionality honors parent required[])", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/nested-optional");

  beforeAll(async () => {
    outputs = await runFixture("nested-optional");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("threads parent required[] into sub-DTO optionality (4 cases) and _optionalDtos", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!;
    expect(schemaFile).toBeDefined();
    const content = schemaFile.content;

    // (a) $ref direto NO required[] → required, sem `?`, fora do set.
    expect(content).toMatch(/shipping\s*=\s*\$state<ShippingInfo>\(new ShippingInfo\(\)\)/);
    // (b) $ref direto FORA do required[] → opcional `?`, dentro do set.
    expect(content).toMatch(/billing\?\s*=\s*\$state<BillingInfo>\(new BillingInfo\(\)\)/);
    // (c) allOf:[{$ref}] nullable FORA do required[] → opcional `?` + `| null`, init null, fora do set.
    expect(content).toMatch(/coupon\?\s*=\s*\$state<CouponInfo \| null>\(null\)/);
    // (d) allOf:[{$ref}] sem nullable NO required[] → required, sem `?`, fora do set (regressão consertada).
    expect(content).toMatch(/audit\s*=\s*\$state<AuditInfo>\(new AuditInfo\(\)\)/);

    // Só o sub-DTO opcional não-nullable (billing) entra no gate de skip.
    expect(content).toMatch(/readonly _optionalDtos = new Set<string>\(\[\s*"billing"\s*\]\)/);
    for (const required of ["shipping", "coupon", "audit"]) {
      expect(content).not.toMatch(new RegExp(`_optionalDtos = new Set<string>\\(\\[[^\\]]*"${required}"`));
    }
  });

  it("passa o _optionalDtos pro bundleInputs, pra não serializar bloco opcional vazio", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!;
    expect(schemaFile.content).toMatch(/bundleInputs\(\s*\{[^}]*\}\s*,\s*this\._optionalDtos\s*,?\s*\)/s);
  });
});

describe("codegen — nullable-object-allof fixture (nullable ObjectType não pode sumir)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/nullable-object-allof");

  beforeAll(async () => {
    outputs = await runFixture("nullable-object-allof");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("mantém a prop nullable declarada como `type:object` + allOf (bug: era descartada)", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    // Nullable + type:object + allOf, fora do required[] → opcional e | null.
    expect(content).toMatch(/responsible\?\s*=\s*\$state<DefaultCrasResponsibleRes \| null>\(null\)/);
    // Mesmo shape, mas NO required[] → sem `?`, ainda | null.
    expect(content).toMatch(/owner\s*=\s*\$state<CrasOwner \| null>\(null\)/);

    // Chegam no constructor (ternário tri-state), no Interface e no bundle.
    expect(content).toMatch(/this\.responsible\s*=\s*params\?\.data\?\.responsible != null/);
    expect(content).toMatch(/responsible\?:\s*DefaultCrasResponsibleResInterface \| null/);
    expect(content).toMatch(/responsible:\s*this\.responsible/);
  });

  it("não regride os shapes de objeto que já funcionavam", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    // type:object + allOf sem nullable → instancia direto.
    expect(content).toMatch(/manager\?\s*=\s*\$state<CrasManager>\(new CrasManager\(\)\)/);
    // $ref direto (sem `type`).
    expect(content).toMatch(/shipping\s*=\s*\$state<CrasShipping>\(new CrasShipping\(\)\)/);
    // allOf sem `type`, nullable.
    expect(content).toMatch(/coupon\?\s*=\s*\$state<CrasCoupon \| null>\(null\)/);
    // additionalProperties é mapa passthrough (Record), não vira ObjectProp nem BuildedInput.
    expect(content).toMatch(/meta\?\s*=\s*\$state<Record<string, string>>\(\)/);
    // …e o único sub-DTO no gate é o opcional não-nullable.
    expect(content).toMatch(/readonly _optionalDtos = new Set<string>\(\["manager"\]\)/);
  });
});

describe("codegen — enum-name-stability fixture (nome de enum não depende de ordem)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/enum-name-stability");

  beforeAll(async () => {
    outputs = await runFixture("enum-name-stability");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("dá nome próprio a cada dono, mesmo reusando o value-set (bug: o 2º roubava o nome do 1º)", () => {
    const enums = outputs.find((o) => o.rel === "enums.ts")!.content;

    // Mesmos 3 valores, dois donos → dois exports, cada um nomeado pelo SEU schema.
    expect(enums).toMatch(/export const ENUM_TENANT_ADDRESS_STATE = \["SP", "RJ", "MG"\]/);
    expect(enums).toMatch(/export const ENUM_MUNICIPALITY_BACK_OFFICE_STATE = \["SP", "RJ", "MG"\]/);
    // O query param do módulo tem o dele e não rouba nenhum dos dois.
    expect(enums).toMatch(/export const ENUM_TENANT_ENTITY_STATE = \["SP", "RJ", "MG"\]/);
  });

  it("desempata colisão de nome com value-sets diferentes, sem emitir export duplicado", () => {
    const enums = outputs.find((o) => o.rel === "enums.ts")!.content;

    // UserRes e UserDto colapsam em ENUM_USER_ENTITY_KIND depois do strip de trash-words.
    // Um fica com o nome curto, o outro cai no tier 2 (nome cru da entidade).
    expect(enums).toMatch(/ENUM_USER_ENTITY_KIND\b/);
    expect(enums).toMatch(/ENUM_USER_(RES|DTO)_KIND\b/);

    const names = [...enums.matchAll(/export const (ENUM_\w+) =/g)].map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => n.includes("KIND"))).toHaveLength(2);
  });

  it("emite enums.ts em ordem alfabética, não em ordem de varredura", () => {
    const enums = outputs.find((o) => o.rel === "enums.ts")!.content;
    const names = [...enums.matchAll(/export const (ENUM_\w+) =/g)].map((m) => m[1]);

    expect(names.length).toBeGreaterThan(1);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});

describe("codegen — array-response fixture (array-root response, non-ref item kinds)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/array-response");

  beforeAll(async () => {
    outputs = await runFixture("array-response");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("emits the array-root response schema the module imports (no dangling import)", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith(".module.svelte.ts"))!;
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"));
    expect(schemaFile, "the per-module schema file must be emitted").toBeDefined();

    // Every XResponse the module imports must be defined in the schema file.
    const imported = [...moduleFile.content.matchAll(/\b(ArrayController_\w+Response)\b/g)].map((m) => m[1]!);
    expect(imported.length).toBeGreaterThan(0);
    for (const name of new Set(imported)) {
      expect(schemaFile!.content).toMatch(new RegExp(`class ${name}\\b`));
    }
  });

  it("types each item kind correctly: primitive string[], enum ENUM_*[], inline child class[], generic Record[]", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!;
    const content = schemaFile.content;

    // primitive: raw string[]
    expect(content).toMatch(/class ArrayController_primitivesResponse\b[\s\S]*?data = \$state<string\[\]>/);
    // enum: ENUM_*[] (not string[])
    expect(content).toMatch(/class ArrayController_enumsResponse\b[\s\S]*?data = \$state<ENUM_\w+\[\]>/);
    // inline object: promoted to a typed child class, hydrated
    expect(content).toMatch(/class ArrayController_inlineResponse\b[\s\S]*?new ArrayController_inlineResponseItem\(/);
    expect(content).toMatch(/class ArrayController_inlineResponseItem\b/);
    expect(content).toMatch(/\blabel\b/);
    // generic empty object: Record<string, unknown>[] (NOT degraded to string[])
    expect(content).toMatch(/class ArrayController_genericResponse\b[\s\S]*?data = \$state<Record<string, unknown>\[\]>/);
  });

  it("preserves static from() for an array-root response", () => {
    const schemaFile = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!;
    expect(schemaFile.content).toMatch(
      /class ArrayController_inlineResponse\b[\s\S]*?static from\(data: ArrayController_inlineResponseInterface\)[\s\S]*?new ArrayController_inlineResponseItem/,
    );
  });
});

describe("codegen — config.toastImport overrides the runtime template's toast path", () => {
  it("rewrites the toast import in reflector.svelte.ts when overridden", async () => {
    const outputs = await runFixture("minimal", {
      config: { toastImport: "$lib/components/notifications/toast.svelte" },
    });
    const runtime = outputs.find((o) => o.rel === "reflector.svelte.ts");
    expect(runtime).toBeDefined();
    expect(runtime!.content).toContain(`from "$lib/components/notifications/toast.svelte"`);
    expect(runtime!.content).not.toContain(`from "$lib/utils/toast.svelte"`);
  });

  it("leaves the default toast import untouched when no override is given", async () => {
    const outputs = await runFixture("minimal");
    const runtime = outputs.find((o) => o.rel === "reflector.svelte.ts");
    expect(runtime!.content).toContain(`from "$lib/utils/toast.svelte"`);
  });
});

describe("codegen — experimental Api class (queryOverride generic)", () => {
  let outputs: Output[] = [];

  beforeAll(async () => {
    outputs = await runFixture("minimal", { experimentalFeatures: true });
  });

  it("emits a *.api.svelte.ts file when experimentalFeatures is enabled", () => {
    const apiFile = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"));
    expect(apiFile, "user.api.svelte.ts should be generated").toBeDefined();
  });

  it("declares queryOverride as the third generic of ApiCallParams for endpoints with query params", () => {
    const apiFile = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"));
    const content = apiFile!.content;

    // _listAll has `limit` query (default: 10 in fixture). The Api class
    // call() must declare a third generic so `params?.queryOverride` in the
    // shared body is type-safe. Match across whitespace (prettier may wrap).
    expect(content).toMatch(
      /ApiCallParams<\s*UserController_listResponseInterface\s*,\s*void\s*,\s*\{\s*limit\?:\s*string\s*\|\s*null;?\s*\}\s*>/,
    );
  });

  it("does NOT add a third generic for endpoints without query params", () => {
    const apiFile = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"));
    const content = apiFile!.content;

    // _create (POST, body only) — `ApiCallParams<UserInterface>` with no
    // extra generics.
    expect(content).toMatch(/ApiCallParams<\s*UserInterface\s*>/);

    // _entity (GET path-only, no query) — paths only, no third generic.
    expect(content).toMatch(/ApiCallParams<\s*UserInterface\s*,\s*\{\s*id:\s*string\s*\}\s*>/);
  });

  it("body of call() reads from params?.queryOverride for query-bearing endpoints", () => {
    const apiFile = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"));
    const content = apiFile!.content;

    // Without the third generic on the type, this access would fail
    // typecheck on the consumer side.
    expect(content).toMatch(/params\?\.queryOverride\s*\?\?\s*this\.querys\.bundle\(\)/);
  });

  it("form endpoint reset() resets the form in-place (stable reference), never reassigns", () => {
    const apiFile = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"));
    const content = apiFile!.content;

    // In-place reset preserves `this.form`, so consumers can use $derived.
    expect(content).toMatch(/reset\(\)\s*\{[\s\S]*?this\.form\.reset\(\)/);
    // The old instance-swap must be gone.
    expect(content).not.toMatch(/this\.form\s*=\s*new\s+UserController_createBody\(\)/);
  });

  it("forwards the caller's request options on every HTTP call", () => {
    const content = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"))!.content;
    const calls = content.match(/api\.(get|post|put|patch|delete)<[\s\S]*?\)\s*;/g) ?? [];

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call).toMatch(/request:\s*params\?\.request/);
  });

  it("stale entity/list calls return their own instance and skip behaviors; mutations stay unguarded", () => {
    const content = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"))!.content;
    const classes = content.split(/(?=export class )/).filter((c) => c.startsWith("export class"));
    const guarded = classes.filter((c) => c.includes("#dataRunId = 0;"));
    const unguarded = classes.filter((c) => !c.includes("#dataRunId"));

    expect(guarded.length).toBeGreaterThan(0);
    for (const cls of guarded) {
      const beforeWrite = cls.slice(0, cls.indexOf("this.data = new"));
      expect(beforeWrite).toMatch(/if \(thisRun !== this\.#dataRunId\)\s*return \{\s*ok: true,\s*data: new \w+\(\{ data: response \}\),?\s*\}/);
      expect(cls.indexOf("thisRun !== this.#dataRunId")).toBeLessThan(cls.indexOf("onSuccess?.(response)"));
    }

    expect(unguarded.some((c) => /api\.(post|delete)</.test(c))).toBe(true);
    for (const cls of unguarded) expect(cls).not.toContain("thisRun");
  });

  it("declares request options on ApiCallParams in the runtime", () => {
    const runtime = outputs.find((o) => o.rel.endsWith("reflector.svelte.ts"))!.content;

    expect(runtime).toMatch(/export type ApiRequestOptions = \{\s*authErrors\?: "redirect" \| "throw";?\s*\}/);
    expect(runtime).toMatch(/ApiCallParams<[^>]*>\s*=\s*\{[^}]*request\?: ApiRequestOptions;/);
  });

  it("matches the committed api-file snapshot (locks the experimental Api contract)", async () => {
    const snapshotDir = path.join(here, "snapshots/minimal-experimental");
    const apiFile = outputs.find((o) => o.rel.endsWith("user.api.svelte.ts"));
    expect(apiFile).toBeDefined();
    await expect(apiFile!.content).toMatchFileSnapshot(path.join(snapshotDir, apiFile!.rel));
  });
});

describe("codegen — sanitizer field config", () => {
  it("emits sanitizer ref + conditional sanitizers import for a matched string field", async () => {
    const outputs = await runFixture("minimal", {
      fieldConfigs: createFieldConfigs([
        { matcher: "fields", names: ["email"], config: { validator: "validateInputs.email", sanitizer: "sanitizers.phone" } },
      ]),
    });
    const schema = outputs.find((o) => o.rel.endsWith("user.schema.svelte.ts"));
    expect(schema).toBeDefined();
    const content = schema!.content;

    // ref emitida dentro do build({...})
    expect(content).toMatch(/sanitizer:\s*sanitizers\.phone/);
    // validator explícito do config (sobrescreve o default emptyString)
    expect(content).toMatch(/validator:\s*validateInputs\.email/);
    // os dois juntos, adjacentes e com vírgula — prova de que o controle de vírgula não quebrou
    expect(content).toMatch(
      /validator:\s*validateInputs\.email,\s*sanitizer:\s*sanitizers\.phone/,
    );
    // import condicional do objeto sanitizers (default path)
    expect(content).toMatch(
      /import\s*\{\s*sanitizers\s*\}\s*from\s*["']\$lib\/sanitizers\/input-sanitizers["']/,
    );
  });

  it("honors config.sanitizersImport override", async () => {
    const outputs = await runFixture("minimal", {
      fieldConfigs: createFieldConfigs([{ matcher: "fields", names: ["email"], config: { sanitizer: "sanitizers.phone" } }]),
      config: { sanitizersImport: "$core/utils/sanitizers/input-sanitizers" },
    });
    const schema = outputs.find((o) => o.rel.endsWith("user.schema.svelte.ts"))!;
    expect(schema.content).toContain(
      `import { sanitizers } from "$core/utils/sanitizers/input-sanitizers"`,
    );
  });

  it("emits no sanitizers import when no field is configured (diffless)", async () => {
    const outputs = await runFixture("minimal");
    const schema = outputs.find((o) => o.rel.endsWith("user.schema.svelte.ts"))!;
    expect(schema.content).not.toMatch(/import\s*\{\s*sanitizers\s*\}/);
    expect(schema.content).not.toMatch(/sanitizer:/);
  });
});

describe("codegen — field config matched by OpenAPI format", () => {
  const snapshotDir = path.join(here, "snapshots/field-config-format");

  /** `build({...})` args of `<field>` inside `export class <schema>`. */
  function fieldBuild(outputs: Output[], schema: string, field: string): string {
    const file = outputs.find((o) => o.rel.endsWith("auth.schema.svelte.ts"));
    if (!file) throw new Error("auth.schema.svelte.ts not generated");
    const classBody = file.content.match(new RegExp(`export class ${schema} \\{[\\s\\S]*?\\n\\}`))?.[0];
    if (!classBody) throw new Error(`class ${schema} not found`);
    const build = classBody.match(new RegExp(`\\b${field} = build\\(\\{[^}]*\\}`))?.[0];
    if (!build) throw new Error(`${schema}.${field} build() not found`);
    return build;
  }

  describe("format entry + conflicting field-name entry", () => {
    let outputs: Output[] = [];

    beforeAll(async () => {
      outputs = await runFixture("field-config-format", {
        fieldConfigs: createFieldConfigs([
          { matcher: "fields", names: ["password"], config: { validator: "validateInputs.minLength" } },
          { matcher: "formats", names: ["strong-password"], config: { validator: "validateInputs.strongPassword" } },
        ]),
      });
    });

    it("matches content snapshots for every generated file", async () => {
      for (const { rel, content } of outputs) {
        await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
      }
    });

    it("format match wins over the field-name match", () => {
      const build = fieldBuild(outputs, "SignUpDto", "password");
      expect(build).toContain("validator: validateInputs.strongPassword");
      expect(build).not.toContain("minLength");
    });

    it("same-name field without the format keeps the field-name config", () => {
      const build = fieldBuild(outputs, "SignInDto", "password");
      expect(build).toContain("validator: validateInputs.minLength");
      expect(build).not.toContain("strongPassword");
    });

    it("emits FORMAT_NAMES / FormatName next to FIELD_NAMES, sorted", () => {
      const fields = outputs.find((o) => o.rel === "fields.ts");
      expect(fields).toBeDefined();
      expect(fields!.content).toMatch(/export const FORMAT_NAMES = \[\s*"email",\s*"strong-password",\s*"uuid",?\s*\] as const;/);
      expect(fields!.content).toContain("export type FormatName = (typeof FORMAT_NAMES)[number];");
    });
  });

  describe("format entry only", () => {
    let outputs: Output[] = [];

    beforeAll(async () => {
      outputs = await runFixture("field-config-format", {
        fieldConfigs: createFieldConfigs([
          { matcher: "formats", names: ["strong-password"], config: { validator: "validateInputs.strongPassword" } },
        ]),
      });
    });

    it("attaches the validator to the field carrying the format", () => {
      expect(fieldBuild(outputs, "SignUpDto", "password")).toContain("validator: validateInputs.strongPassword");
    });

    it("does not attach it to a same-name field without the format", () => {
      const build = fieldBuild(outputs, "SignInDto", "password");
      expect(build).not.toContain("strongPassword");
      expect(build).toContain("validator: validateInputs.emptyString");
    });
  });

  it("emits an empty FORMAT_NAMES when the contract declares no format", async () => {
    const outputs = await runFixture("minimal");
    const fields = outputs.find((o) => o.rel === "fields.ts");
    expect(fields!.content).toMatch(/export const FORMAT_NAMES = \[\] as const;/);
  });
});

describe("codegen — error-envelope responses never define the success return", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/error-envelope-response");

  beforeAll(async () => {
    outputs = await runFixture("error-envelope-response");
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("DELETE with only a 204 success keeps the null response type (bug: the 400 envelope leaked in)", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("widget.module.svelte.ts"))!;
    const content = moduleFile.content;

    // The 4xx envelope declares `data: { type: object, enum: [null] }`, which the
    // analyzer used to read as a `string` enum response → `api.delete<string, unknown>`
    // and `data: response.data` (TS error: no `data` on `string`).
    expect(content).toMatch(/api\.delete<null, unknown>/);
    expect(content).toMatch(/return \{ ok: true, data: null \}/);
  });

  it("a 2xx response wins even when the error envelopes are declared first", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("widget.module.svelte.ts"))!;
    const content = moduleFile.content;

    // entity GET: 404 declared before 200 → must still type against Widget.
    expect(content).toMatch(/api\.get<WidgetInterface, unknown>/);
    expect(content).toMatch(/return \{\s*ok: true,\s*data: new Widget\(\{ data: response \}\),?\s*\}/);

    // list GET: 400 declared before 200 → must still type against the list response.
    expect(content).toMatch(/api\.get<\s*WidgetController_listResponseInterface,\s*unknown\s*>/);
    expect(content).toMatch(/WidgetController_listResponse\.from\(\s*response\.data,?\s*\)/);
  });

  it("an unnamed inline enum response degrades to a primitive, not to `response.data` on a string", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("widget.module.svelte.ts"))!;
    const content = moduleFile.content;

    // `{ type: string, enum: [...] }` with no x-enum-name/title => responseType "string".
    expect(content).toMatch(/api\.get<string, unknown>/);
    // The returned expression must be the body itself, never `response.data`.
    expect(content).not.toMatch(/ok: true, data: response\.data/);
  });

  it("a named enum response returns the body, never `response.data`", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("widget.module.svelte.ts"))!;
    const content = moduleFile.content;

    // x-enum-name → the raw alias is used as the api call generic, so `.data`
    // would not exist on the resolved type. (The alias itself is not exported by
    // the generated schema file — a pre-existing import gap, locked separately.)
    expect(content).toMatch(/api\.get<ENUM_WIDGET_SHAPE, unknown>/);
    expect(content).not.toMatch(/ok: true, data: response\.data/);
  });

  it("never emits an untyped `response.data` return anywhere in the module", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("widget.module.svelte.ts"))!;
    expect(moduleFile.content).not.toMatch(/ok: true,\s*data:\s*response\.data/);
  });
});

describe("codegen — Nest multi-path controllers", () => {
  let outputs: Output[] = [];

  beforeAll(async () => {
    outputs = await runFixture("nest-path-aliases");
  });

  it("never leaks the [n] alias suffix into generated identifiers", () => {
    const controllers = outputs.filter((o) => o.rel.startsWith("controllers/"));
    expect(controllers.length).toBeGreaterThan(0);
    for (const { rel, content } of controllers) {
      expect(content, rel).not.toMatch(/\w\[\d+\]/);
    }
  });

  it("drops an alias whose canonical operation exists and keeps the canonical path", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("affiliate-customer.module.svelte.ts"))!;
    expect(moduleFile.content).toContain("customer/affiliate");
    expect(moduleFile.content).not.toContain("customer/arpiam/affiliate");
  });

  it("keeps an alias-only operation under its canonical name", () => {
    const moduleFile = outputs.find((o) => o.rel.endsWith("affiliate-public.module.svelte.ts"))!;
    expect(moduleFile.content).toMatch(/signUp/);
    expect(moduleFile.content).toContain("recommenderAccountId");
  });
});

function collect(root: string, dir: string, out: Output[] = []): Output[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collect(root, p, out);
    } else {
      out.push({
        rel: path.relative(root, p).split(path.sep).join("/"),
        content: fs.readFileSync(p, "utf8"),
      });
    }
  }
  return out;
}

describe("codegen — oneof-primitives fixture (oneOf inline não pode gerar tipo vazio)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/oneof-primitives");

  beforeAll(async () => {
    outputs = await runFixture("oneof-primitives");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("tipa oneOf de primitivos como union TS (bug: saía `value: ` e o prettier morria)", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    expect(content).toMatch(/value:\s*string \| number;/);
    expect(content).toMatch(/value\s*=\s*\$state<string \| number>\(\)/);
  });

  it("deduplica integer/number e respeita nullable e opcional", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    expect(content).toMatch(/hint\?:\s*number \| boolean \| null;/);
  });

  it("mistura $ref, enum literal e array no mesmo oneOf", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    expect(content).toMatch(/mixed:\s*ReportMoneyInterface \| "N\/A" \| "PENDING" \| string\[\];/);
  });

  it("membro inline sem forma primitiva cai em unknown, nunca em tipo vazio", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    expect(content).toMatch(/opaque\?:\s*unknown;/);
    expect(content).toMatch(/bag\?:\s*string \| Record<string, number>;/);
  });
});

describe("codegen — free-form-maps fixture (additionalProperties não é string)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/free-form-maps");

  beforeAll(async () => {
    outputs = await runFixture("free-form-maps");
  });

  it("generates the expected set of files", () => {
    expect(outputs.map((o) => o.rel).sort()).toMatchSnapshot();
  });

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("tipa mapa como Record passthrough (bug: virava BuildedInput<string> com example '[object Object]')", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    expect(content).toMatch(/labels\?:\s*Record<string, string> \| null;/);
    expect(content).toMatch(/labels\?\s*=\s*\$state<Record<string, string> \| null>\(\)/);
    expect(content).toMatch(/totals\?:\s*Record<string, number>;/);
    expect(content).not.toContain("[object Object]");
  });

  it("tipa array de mapas como Record[] (bug: virava string[])", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    expect(content).toMatch(/rows:\s*Record<string, unknown>\[\];/);
    expect(content).toMatch(/bareRows\?:\s*Record<string, unknown>\[\];/);
  });

  it("mapa de $ref referencia a Interface do schema e mantém a dependência", () => {
    const content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;

    expect(content).toMatch(/columnsByKey:\s*Record<string, SheetColumnInterface>;/);
    expect(content).toMatch(/columnGroups\?:\s*Record<string, SheetColumnInterface>\[\];/);
    expect(content).toMatch(/export interface SheetColumnInterface/);
  });
});

describe("codegen — enum opcional em response não inventa valor", () => {
  let content = "";

  beforeAll(async () => {
    const outputs = await runFixture("oneof-primitives");
    content = outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;
  });

  it("enum opcional ausente fica ausente (bug: build() devolvia o primeiro valor do enum)", () => {
    expect(content).toMatch(/if \(params\?\.data\?\.kind !== undefined\)\s*this\.kind = build\(/);
  });

  it("hydrate cria o input quando o enum opcional chega depois", () => {
    expect(content).toMatch(/if \(this\.kind\) this\.kind\.hydrate\(data\.kind as never\);\s*else\s*this\.kind = build\(\{\s*key: data\.kind,/);
  });

  it("enum obrigatório continua construído sempre", () => {
    expect(content).toMatch(/^\s*this\.unit = build\(\{\s*key: params\?\.data\?\.unit,/m);
  });
});

describe("codegen — nullable-enum fixture (enum nullable não pode perder o null)", () => {
  let outputs: Output[] = [];
  const snapshotDir = path.join(here, "snapshots/nullable-enum");

  beforeAll(async () => {
    outputs = await runFixture("nullable-enum");
  });

  const schema = () => outputs.find((o) => o.rel.endsWith(".schema.svelte.ts"))!.content;
  const classBody = (name: string) => {
    const content = schema();
    const start = content.indexOf(`export class ${name} {`);
    return content.slice(start, content.indexOf("\nexport ", start + 1));
  };

  it("matches content snapshots for every generated file", async () => {
    for (const { rel, content } of outputs) {
      await expect(content).toMatchFileSnapshot(path.join(snapshotDir, rel));
    }
  });

  it("request DTO: enum required + nullable fica sempre presente, init null", () => {
    const dto = classBody("CreateProgramDto");

    expect(dto).toMatch(/\bkind:\s*BuildedInput<ENUM_\w+_KIND \| null>;/);
    expect(dto).toMatch(/key:\s*params\?\.data\?\.kind \?\? null/);
    expect(dto).toMatch(/nullable:\s*true/);
  });

  it("request DTO: enum opcional + nullable é tri-state (undefined omite, null limpa)", () => {
    const dto = classBody("CreateProgramDto");

    expect(dto).toMatch(/\bunit:\s*BuildedInput<ENUM_\w+_UNIT \| null \| undefined>;/);
    expect(dto).toMatch(/key:\s*params\?\.data\?\.unit,/);
    expect(dto).not.toMatch(/params\?\.data\?\.unit \?\? null/);
    expect(dto).toMatch(/example:\s*undefined/);
  });

  it("request DTO: reset() devolve o tri-state ao pristine (undefined)", () => {
    const dto = classBody("CreateProgramDto");
    const reset = dto.slice(dto.indexOf("reset(): void {"));

    expect(reset).toMatch(/this\.unit\.value = undefined;/);
    expect(reset).not.toMatch(/this\.kind\.value = undefined/);
  });

  it("request DTO: enum opcional sem nullable continua opcional e sem null", () => {
    const dto = classBody("CreateProgramDto");

    expect(dto).toMatch(/\bicon\?:\s*BuildedInput<ENUM_\w+_ICON>;/);
  });

  it("response DTO: enum opcional + nullable fica opcional, aceita null e some quando ausente", () => {
    const res = classBody("ProgramRes");

    expect(res).toMatch(/\bunit\?:\s*BuildedInput<ENUM_\w+_UNIT \| null>;/);
    expect(res).toMatch(/if \(params\?\.data\?\.unit !== undefined\)/);
    expect(res).toMatch(/\bicon\?:\s*BuildedInput<ENUM_\w+_ICON>;/);
  });

  it("interface: nullable aceita null sem perder a opcionalidade", () => {
    expect(schema()).toMatch(/\bunit\?:\s*ENUM_\w+_UNIT \| null;/);
    expect(schema()).toMatch(/\bkind:\s*ENUM_\w+_KIND \| null;/);
  });
});
