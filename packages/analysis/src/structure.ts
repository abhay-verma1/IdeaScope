import { quantile } from '@ideascope/core';
import { Node, Project, SyntaxKind, ts, type SourceFile as TsSourceFile } from 'ts-morph';
import { isAnalyzableSourceFile } from './files';

export interface SourceText {
  path: string;
  text: string;
}

export const COMPLEXITY_THRESHOLD = 10;

export interface StructureFeatures {
  files: number;
  tsFiles: number;
  jsFiles: number;
  codeLines: number;
  functions: number;
  complexity: {
    mean: number;
    p90: number;
    max: number;
    overThreshold: number;
    worst: { name: string; path: string; complexity: number } | null;
  };
  modules: {
    internalImports: number;
    cycles: number;
    filesInCycles: number;
    mostImported: { path: string; importedBy: number } | null;
  };
  tests: {
    files: number;
    cases: number;
    assertions: number;
  };
  explicitAny: number;
}

const FUNCTION_KINDS = new Set([
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.FunctionExpression,
  SyntaxKind.ArrowFunction,
  SyntaxKind.MethodDeclaration,
  SyntaxKind.Constructor,
  SyntaxKind.GetAccessor,
  SyntaxKind.SetAccessor,
]);

const DECISION_KINDS = new Set([
  SyntaxKind.IfStatement,
  SyntaxKind.ConditionalExpression,
  SyntaxKind.ForStatement,
  SyntaxKind.ForInStatement,
  SyntaxKind.ForOfStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.DoStatement,
  SyntaxKind.CaseClause,
  SyntaxKind.CatchClause,
]);
const BRANCHING_OPERATORS = new Set([
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
]);

const TEST_PATH = /(^|\/)(__tests__|tests?)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_CALLS = new Set(['it', 'test']);
const ASSERT_CALLS = new Set(['expect', 'assert']);
const RESOLVE_EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'];

export function isTestPath(path: string): boolean {
  return TEST_PATH.test(path.replaceAll('\\', '/').toLowerCase());
}

export function cyclomaticComplexity(fn: Node): number {
  let complexity = 1;
  fn.forEachDescendant((node, traversal) => {
    if (FUNCTION_KINDS.has(node.getKind())) {
      traversal.skip();
      return;
    }
    if (DECISION_KINDS.has(node.getKind())) complexity++;
    else if (
      Node.isBinaryExpression(node) &&
      BRANCHING_OPERATORS.has(node.getOperatorToken().getKind())
    ) {
      complexity++;
    }
  });
  return complexity;
}

export function countCodeLines(text: string): number {
  let count = 0;
  let inBlockComment = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (inBlockComment) {
      if (line.includes('*/')) inBlockComment = false;
      continue;
    }
    if (line === '' || line.startsWith('//')) continue;
    if (line.startsWith('/*')) {
      if (!line.includes('*/')) inBlockComment = true;
      continue;
    }
    count++;
  }
  return count;
}

function rootIdentifier(node: Node): string | null {
  let current: Node = node;
  for (;;) {
    if (Node.isIdentifier(current)) return current.getText();
    if (Node.isCallExpression(current)) current = current.getExpression();
    else if (Node.isPropertyAccessExpression(current)) current = current.getExpression();
    else return null;
  }
}

function functionName(fn: Node): string {
  if (Node.isFunctionDeclaration(fn) || Node.isMethodDeclaration(fn)) {
    return fn.getName() ?? '(anonymous)';
  }
  if (Node.isConstructorDeclaration(fn)) return 'constructor';
  const parent = fn.getParent();
  if (parent && Node.isVariableDeclaration(parent)) return parent.getName();
  if (parent && Node.isPropertyAssignment(parent)) return parent.getName();
  return '(anonymous)';
}

function relativeImports(file: TsSourceFile): string[] {
  const out: string[] = [];
  for (const d of file.getImportDeclarations()) out.push(d.getModuleSpecifierValue());
  for (const d of file.getExportDeclarations()) {
    const spec = d.getModuleSpecifierValue();
    if (spec) out.push(spec);
  }
  for (const call of file.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const callee = call.getExpression();
    const isRequire = Node.isIdentifier(callee) && callee.getText() === 'require';
    const isDynamic = callee.getKind() === SyntaxKind.ImportKeyword;
    const arg = call.getArguments()[0];
    if ((isRequire || isDynamic) && arg && Node.isStringLiteral(arg)) {
      out.push(arg.getLiteralValue());
    }
  }
  return out.filter((s) => s.startsWith('./') || s.startsWith('../'));
}

function joinPath(fromFile: string, specifier: string): string {
  const parts = fromFile.split('/').slice(0, -1);
  for (const segment of specifier.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.join('/');
}

function resolveImport(fromFile: string, specifier: string, known: Set<string>): string | null {
  const base = joinPath(fromFile, specifier);
  const withoutJs = base.replace(/\.[cm]?jsx?$/, '');
  for (const candidate of [base, withoutJs]) {
    for (const ext of RESOLVE_EXTENSIONS) {
      if (known.has(candidate + ext)) return candidate + ext;
    }
    for (const ext of RESOLVE_EXTENSIONS.slice(1)) {
      if (known.has(`${candidate}/index${ext}`)) return `${candidate}/index${ext}`;
    }
  }
  return null;
}

export function importCycles(graph: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];

  const visit = (v: string) => {
    indices.set(v, index);
    low.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!indices.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, indices.get(w)!));
      }
    }
    if (low.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1) cycles.push(component.sort());
    }
  };
  for (const v of graph.keys()) if (!indices.has(v)) visit(v);
  return cycles;
}

export function analyzeSources(sources: readonly SourceText[]): StructureFeatures {
  const project = new Project({
    useInMemoryFileSystem: true,
    skipFileDependencyResolution: true,
    compilerOptions: { allowJs: true, jsx: ts.JsxEmit.Preserve },
  });
  const files = sources
    .map((s) => ({ ...s, path: s.path.replaceAll('\\', '/') }))
    .filter((s) => isAnalyzableSourceFile(s.path));
  const known = new Set(files.map((f) => f.path));

  const complexities: { name: string; path: string; complexity: number }[] = [];
  const graph = new Map<string, Set<string>>();
  let codeLines = 0;
  let testFiles = 0;
  let cases = 0;
  let assertions = 0;
  let explicitAny = 0;

  for (const source of files) {
    const file = project.createSourceFile(`/${source.path}`, source.text, { overwrite: true });
    codeLines += countCodeLines(source.text);
    const isTest = isTestPath(source.path);
    if (isTest) testFiles++;

    file.forEachDescendant((node) => {
      const kind = node.getKind();
      if (FUNCTION_KINDS.has(kind)) {
        complexities.push({
          name: functionName(node),
          path: source.path,
          complexity: cyclomaticComplexity(node),
        });
      } else if (kind === SyntaxKind.AnyKeyword) {
        explicitAny++;
      } else if (Node.isCallExpression(node)) {
        const root = rootIdentifier(node.getExpression());
        if (root && ASSERT_CALLS.has(root) && Node.isIdentifier(node.getExpression())) {
          assertions++;
        } else if (root && TEST_CALLS.has(root)) {
          const first = node.getArguments()[0];
          if (
            first &&
            (Node.isStringLiteral(first) ||
              Node.isNoSubstitutionTemplateLiteral(first) ||
              Node.isTemplateExpression(first))
          ) {
            cases++;
          }
        }
      }
    });

    const targets = new Set<string>();
    for (const spec of relativeImports(file)) {
      const target = resolveImport(source.path, spec, known);
      if (target && target !== source.path) targets.add(target);
    }
    graph.set(source.path, targets);
  }

  const importedBy = new Map<string, number>();
  let internalImports = 0;
  for (const targets of graph.values()) {
    for (const t of targets) {
      internalImports++;
      importedBy.set(t, (importedBy.get(t) ?? 0) + 1);
    }
  }
  const mostImported = [...importedBy.entries()].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
  )[0];
  const cycles = importCycles(graph);
  const sorted = complexities.map((c) => c.complexity).sort((a, b) => a - b);
  const worst = [...complexities].sort((a, b) => b.complexity - a.complexity)[0] ?? null;

  return {
    files: files.length,
    tsFiles: files.filter((f) => /\.[cm]?tsx?$/.test(f.path)).length,
    jsFiles: files.filter((f) => /\.[cm]?jsx?$/.test(f.path)).length,
    codeLines,
    functions: complexities.length,
    complexity: {
      mean: sorted.length === 0 ? 0 : sorted.reduce((a, b) => a + b, 0) / sorted.length,
      p90: sorted.length === 0 ? 0 : quantile(sorted, 0.9),
      max: sorted.at(-1) ?? 0,
      overThreshold: sorted.filter((c) => c > COMPLEXITY_THRESHOLD).length,
      worst,
    },
    modules: {
      internalImports,
      cycles: cycles.length,
      filesInCycles: cycles.reduce((s, c) => s + c.length, 0),
      mostImported: mostImported ? { path: mostImported[0], importedBy: mostImported[1] } : null,
    },
    tests: { files: testFiles, cases, assertions },
    explicitAny,
  };
}
