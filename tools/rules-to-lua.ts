import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import * as tstl from "typescript-to-lua";

type Declaration = ts.FunctionDeclaration | ts.VariableStatement;

interface HandTranslation {
  file: string;
  name: string;
  original: string;
  lua: string;
}

interface Rules {
  program: ts.Program;
  checker: ts.TypeChecker;
  needed: Set<ts.Statement>;
}

export interface GearRules {
  lua: string;
  reads: Map<string, Set<string>>;
}

interface Rewriting {
  checker: ts.TypeChecker;
  problems: string[];
  visit: (node: ts.Node) => ts.Node;
}

type Rewrite = (node: ts.Node, rewriting: Rewriting) => ts.Node | null;

const SOURCE_FOLDER = path.join(import.meta.dirname, "..", "web", "src").replaceAll("\\", "/") + "/";
const SUPPORT_FILE = path.join(import.meta.dirname, "rules-support.lua");
const USAGE = "Usage: node tools/rules-to-lua.ts <Lua file to write>";
const ENTRY_FILE = "rules-entry.ts";
const SUPPORT_TYPES_FILE = "rules-support.d.ts";
const LEFT_OUT_FILE = "questie.ts";

const RULE_ENTRIES: Record<string, string[]> = {
  "addon-save.ts": ["addonSnapshot", "inventoryOf", "savedCharacters"],
  "buy-and-enchant.ts": ["plannedBuys"],
  "item-catalog.ts": ["itemById"],
  "keyed-cache.ts": ["forgetAllEntries"],
  "prices.ts": ["formatMoney", "roundedMoney"],
  "scoring.ts": ["activeSpec", "canUseItem", "characterPlaystyle", "characterWeights", "chosenTalentSpec", "hasFeralSpec", "isPvpRuleset", "isTwoHanded", "itemScore", "shareBaseline", "slotShare", "slotsForItem", "specLabel", "specPreset", "talentSpecsOf"]
};

const HAND_TRANSLATIONS: HandTranslation[] = [
  {
    file: "addon-save.ts", name: "ITEM_LINK",
    original: "const ITEM_LINK = /\\|Hitem:([^|]*)\\|h\\[([^\\]]*)\\]/;",
    lua: "const ITEM_LINK = { exec(text: string): string[] | null { return itemLinkParts(text); } };"
  },
  {
    file: "addon-save.ts", name: "LINK_QUALITY",
    original: "const LINK_QUALITY = /\\|cnIQ(\\d)/;",
    lua: "const LINK_QUALITY = { exec(text: string): string[] | null { return linkQualityParts(text); } };"
  },
  {
    file: "addon-save.ts", name: "SCHOOL_DAMAGE_STAT",
    original: "const SCHOOL_DAMAGE_STAT = /^(ARCANE|FIRE|FROST|HOLY|NATURE|PHYSICAL|SHADOW)_DAMAGE_DONE$/;",
    lua: "const SCHOOL_DAMAGE_STAT = { test(text: string): boolean { return isSchoolDamage(text); } };"
  },
  {
    file: "prices.ts", name: "BLACK_MARKET",
    original: "const BLACK_MARKET = /Black Market/i;",
    lua: "const BLACK_MARKET = { test(text: string): boolean { return text.toLowerCase().includes(\"black market\"); } };"
  },
  {
    file: "scoring.ts", name: "NEEDED_PROFESSION",
    original: "const NEEDED_PROFESSION = /^Requires (.+) \\((\\d+)\\)$/;",
    lua: "const NEEDED_PROFESSION = { exec(text: string): string[] | null { return neededProfession(text); } };"
  },
  {
    file: "owned-gear.ts", name: "sourcePerCopy",
    original: "function sourcePerCopy(stack: HeldStack): ItemSource[] { return new Array<ItemSource>(stack.count).fill(stack.source); }",
    lua: "function sourcePerCopy(stack: HeldStack): ItemSource[] { const copies: ItemSource[] = []; for (let copy = 0; copy < stack.count; copy += 1) { copies.push(stack.source); } return copies; }"
  }
];

const SUPPORT_TYPES = [
  "declare function given<T>(this: void, value: T): T;",
  "declare function truth(this: void, value: unknown): boolean;",
  "declare function keyOf(this: void, key: unknown): any;",
  "declare function keysOf(this: void, source: unknown): string[];",
  "declare function valuesOf<T>(this: void, source: Record<string, T>): T[];",
  "declare function entriesOf<T>(this: void, source: Record<string, T>): [string, T][];",
  "declare function asNumber(this: void, value: unknown): number;",
  "declare function asText(this: void, value: unknown): string;",
  "declare function asNumberOfEach(value: unknown): number;",
  "declare function asTextOfEach(value: unknown): string;",
  "declare function truthOfEach(value: unknown): boolean;",
  "declare function identityText(this: void, value: unknown): string;",
  "declare function bitAnd(this: void, first: number, second: number): number;",
  "declare function assignOver<T, S>(this: void, target: T, source: S, cleared: string[]): T & S;",
  "declare function pushAll(this: void, list: any, added: any): void;",
  "declare function withoutGaps<T>(this: void, ...values: (T | null | undefined)[]): T[];",
  "declare function cacheKeys(this: void, ...values: unknown[]): unknown[];",
  "declare function neededProfession(this: void, text: string): string[] | null;",
  "declare function itemLinkParts(this: void, text: string): string[] | null;",
  "declare function linkQualityParts(this: void, text: string): string[] | null;",
  "declare function isSchoolDamage(this: void, text: string): boolean;",
  "declare function needsQuestie(this: void, name: string): any;"
].join("\n");

const SUPPORT_NAMES = Array.from(SUPPORT_TYPES.matchAll(/declare function (\w+)/g), function nameIn(match) { return match[1]; });
const LISTS_READ_BY_PLACE = ["detectTalentHit"];
const PAUSING_FUNCTIONS = ["__TS__ArrayFilter", "__TS__ArrayFlatMap", "__TS__ArrayMap", "__TS__ArraySome"];
const UNTRANSLATED_METHOD = /:(at|charAt|concat|endsWith|every|filter|find|findIndex|flat|flatMap|includes|indexOf|join|map|pop|push|reduce|repeat|replace|reverse|shift|slice|some|sort|splice|split|startsWith|toLowerCase|toUpperCase|trim|unshift)\(/;
const WHOLE_NUMBER = /^(0|[1-9]\d*)$/;

const CONVERSIONS: Record<string, string> = { Number: "asNumber", String: "asText", Boolean: "truth" };
const CONVERSIONS_OF_EACH: Record<string, string> = { Number: "asNumberOfEach", String: "asTextOfEach", Boolean: "truthOfEach" };
const SUPPORTED_CALLS: Record<string, string> = Object.assign({
  "Object.keys": "keysOf", "Object.values": "valuesOf", "Object.entries": "entriesOf", "JSON.stringify": "identityText"
}, CONVERSIONS);
const UNSUPPORTED_METHODS = ["localeCompare", "toLocaleString", "normalize", "codePointAt", "matchAll", "parse"];
const OTHER_BIT_OPERATORS = [ts.SyntaxKind.BarToken, ts.SyntaxKind.CaretToken, ts.SyntaxKind.LessThanLessThanToken, ts.SyntaxKind.GreaterThanGreaterThanToken, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken];

const TRANSLATED_SORT = [
  "        table.sort(",
  "            self,",
  "            function(a, b) return compareFn(nil, a, b) < 0 end",
  "        )"
].join("\n");

const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  types: [],
  strict: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  rewriteRelativeImportExtensions: true
};

function siteFileName(file: ts.SourceFile): string | null {
  if (!file.fileName.startsWith(SOURCE_FOLDER)) {
    return null;
  }
  return file.fileName.slice(SOURCE_FOLDER.length);
}

function isDeclaration(statement: ts.Node): statement is Declaration {
  return ts.isFunctionDeclaration(statement) || ts.isVariableStatement(statement);
}

function nameOf(declaration: Declaration): string {
  if (ts.isFunctionDeclaration(declaration)) {
    return (declaration.name as ts.Identifier).text;
  }
  return declaration.declarationList.declarations[0].name.getText();
}

function isLeftOut(statement: ts.Statement): boolean {
  return ts.isFunctionDeclaration(statement) && siteFileName(statement.getSourceFile()) === LEFT_OUT_FILE;
}

function topStatementOf(node: ts.Node): ts.Statement | null {
  let current = node;
  while (current.parent && !ts.isSourceFile(current.parent)) {
    current = current.parent;
  }
  if (!current.parent) {
    return null;
  }
  return current as ts.Statement;
}

function symbolBehind(node: ts.Node, checker: ts.TypeChecker): ts.Symbol | undefined {
  const symbol = checker.getSymbolAtLocation(node);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
    return checker.getAliasedSymbol(symbol);
  }
  return symbol;
}

function declaredIn(node: ts.Identifier, checker: ts.TypeChecker): Declaration[] {
  const declarations: Declaration[] = [];
  const symbol = symbolBehind(node, checker);
  for (const declaration of symbol?.declarations || []) {
    const statement = topStatementOf(declaration);
    if (statement !== null && siteFileName(statement.getSourceFile()) !== null && isDeclaration(statement)) {
      declarations.push(statement);
    }
  }
  return declarations;
}

function addNeededBy(statement: ts.Statement, rules: Rules): void {
  if (rules.needed.has(statement)) {
    return;
  }
  rules.needed.add(statement);
  if (isLeftOut(statement)) {
    return;
  }
  function follow(node: ts.Node): void {
    if (ts.isIdentifier(node)) {
      for (const declaration of declaredIn(node, rules.checker)) {
        addNeededBy(declaration, rules);
      }
    }
    ts.forEachChild(node, follow);
  }
  follow(statement);
}

function declarationNamed(file: ts.SourceFile, name: string): Declaration {
  for (const statement of file.statements) {
    if (isDeclaration(statement) && nameOf(statement) === name) {
      return statement;
    }
  }
  throw new Error(path.basename(file.fileName) + " has no " + name);
}

function neededRules(): Rules {
  const fileNames = Object.keys(RULE_ENTRIES).map(function inSource(fileName) {
    return SOURCE_FOLDER + fileName;
  });
  const program = ts.createProgram(fileNames, Object.assign({ noEmit: true }, COMPILER_OPTIONS));
  const rules: Rules = { program: program, checker: program.getTypeChecker(), needed: new Set() };
  for (const fileName of Object.keys(RULE_ENTRIES)) {
    for (const name of RULE_ENTRIES[fileName]) {
      addNeededBy(declarationNamed(program.getSourceFile(SOURCE_FOLDER + fileName) as ts.SourceFile, name), rules);
    }
  }
  return rules;
}

function placeOf(node: ts.Node): string {
  const file = node.getSourceFile();
  return path.basename(file.fileName) + ":" + (file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
}

function call(name: string, callArguments: ts.Expression[]): ts.CallExpression {
  return ts.factory.createCallExpression(ts.factory.createIdentifier(name), undefined, callArguments);
}

function visited(node: ts.Expression, rewriting: Rewriting): ts.Expression {
  return rewriting.visit(node) as ts.Expression;
}

function partsOf(type: ts.Type): ts.Type[] {
  if (type.isUnion()) {
    return type.types;
  }
  return [type];
}

function isZeroOrEmptyPossible(type: ts.Type): boolean {
  if (type.isStringLiteral()) {
    return type.value === "";
  }
  if (type.isNumberLiteral()) {
    return type.value === 0;
  }
  return (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter | ts.TypeFlags.String | ts.TypeFlags.Number)) !== 0;
}

function canBeZeroOrEmpty(node: ts.Expression, rewriting: Rewriting): boolean {
  return partsOf(rewriting.checker.getTypeAtLocation(node)).some(isZeroOrEmptyPossible);
}

function isNothingType(type: ts.Type): boolean {
  return (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0;
}

function canBeNothing(type: ts.Type): boolean {
  return partsOf(type).some(isNothingType);
}

function isBinary(node: ts.Node, operator: ts.SyntaxKind): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === operator;
}

function isNot(node: ts.Node): node is ts.PrefixUnaryExpression {
  return ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken;
}

function condition(node: ts.Expression, rewriting: Rewriting): ts.Expression {
  if (ts.isParenthesizedExpression(node)) {
    return ts.factory.createParenthesizedExpression(condition(node.expression, rewriting));
  }
  if (isNot(node)) {
    return ts.factory.createLogicalNot(ts.factory.createParenthesizedExpression(condition(node.operand, rewriting)));
  }
  if (isBinary(node, ts.SyntaxKind.AmpersandAmpersandToken) || isBinary(node, ts.SyntaxKind.BarBarToken)) {
    return ts.factory.createBinaryExpression(condition(node.left, rewriting), node.operatorToken, condition(node.right, rewriting));
  }
  if (canBeZeroOrEmpty(node, rewriting)) {
    return call("given", [visited(node, rewriting)]);
  }
  return visited(node, rewriting);
}

function rewriteCondition(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (ts.isIfStatement(node)) {
    return ts.factory.updateIfStatement(node, condition(node.expression, rewriting), rewriting.visit(node.thenStatement) as ts.Statement, node.elseStatement && rewriting.visit(node.elseStatement) as ts.Statement);
  }
  if (ts.isWhileStatement(node)) {
    return ts.factory.updateWhileStatement(node, condition(node.expression, rewriting), rewriting.visit(node.statement) as ts.Statement);
  }
  if (isNot(node)) {
    return condition(node, rewriting);
  }
  return null;
}

function rewriteEitherOr(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!isBinary(node, ts.SyntaxKind.BarBarToken) && !isBinary(node, ts.SyntaxKind.AmpersandAmpersandToken)) {
    return null;
  }
  if (!canBeZeroOrEmpty(node.left, rewriting)) {
    return null;
  }
  return ts.factory.createBinaryExpression(call("given", [visited(node.left, rewriting)]), node.operatorToken, visited(node.right, rewriting));
}

function rewriteBits(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!isBinary(node, ts.SyntaxKind.AmpersandToken)) {
    return null;
  }
  return call("bitAnd", [visited(node.left, rewriting), visited(node.right, rewriting)]);
}

function requiredPropertyCanBeNull(property: ts.Symbol, type: ts.Type): boolean {
  return (property.flags & ts.SymbolFlags.Optional) === 0 && partsOf(type).some(function isNull(part) {
    return (part.flags & ts.TypeFlags.Null) !== 0;
  });
}

function clearedBy(source: ts.Expression, rewriting: Rewriting): string[] {
  return rewriting.checker.getPropertiesOfType(rewriting.checker.getTypeAtLocation(source)).filter(function mayClear(property) {
    const type = rewriting.checker.getTypeOfSymbolAtLocation(property, source);
    if (ts.isObjectLiteralExpression(source)) {
      return canBeNothing(type);
    }
    return requiredPropertyCanBeNull(property, type);
  }).map(function nameOfProperty(property) { return property.name; });
}

function rewriteAssign(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!ts.isCallExpression(node) || node.expression.getText() !== "Object.assign") {
    return null;
  }
  let target = visited(node.arguments[0], rewriting);
  for (const source of node.arguments.slice(1)) {
    const cleared = clearedBy(source, rewriting).map(function quoted(name) {
      return ts.factory.createStringLiteral(name);
    });
    target = call("assignOver", [target, visited(source, rewriting), ts.factory.createArrayLiteralExpression(cleared)]);
  }
  return target;
}

function rewritePushOfList(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "push" || !node.arguments.some(ts.isSpreadElement)) {
    return null;
  }
  if (node.arguments.length > 1 || !ts.isExpressionStatement(node.parent)) {
    rewriting.problems.push(placeOf(node) + " pushes a list together with something else, or uses the new length");
  }
  return call("pushAll", [visited(node.expression.expression, rewriting), visited((node.arguments[0] as ts.SpreadElement).expression, rewriting)]);
}

function visitedArgument(argument: ts.Expression, rewriting: Rewriting): ts.Expression {
  if (ts.isIdentifier(argument) && CONVERSIONS_OF_EACH[argument.text] !== undefined) {
    return ts.factory.createIdentifier(CONVERSIONS_OF_EACH[argument.text]);
  }
  return visited(argument, rewriting);
}

function rewriteCall(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!ts.isCallExpression(node)) {
    return null;
  }
  const callArguments = node.arguments.map(function argumentOf(argument) {
    return visitedArgument(argument, rewriting);
  });
  const supported = SUPPORTED_CALLS[node.expression.getText()];
  if (supported !== undefined) {
    return call(supported, callArguments);
  }
  return ts.factory.updateCallExpression(node, visited(node.expression, rewriting), node.typeArguments, callArguments);
}

function isList(type: ts.Type, checker: ts.TypeChecker): boolean {
  return partsOf(checker.getNonNullableType(type)).every(function isListPart(part) {
    return checker.isArrayType(part) || checker.isTupleType(part);
  });
}

function isTextKey(node: ts.Expression, checker: ts.TypeChecker): boolean {
  return partsOf(checker.getNonNullableType(checker.getTypeAtLocation(node))).some(function isText(part) {
    return (part.flags & (ts.TypeFlags.String | ts.TypeFlags.Any)) !== 0;
  });
}

function rewriteLookup(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!ts.isElementAccessExpression(node) || ts.isStringLiteral(node.argumentExpression)) {
    return null;
  }
  if (isList(rewriting.checker.getTypeAtLocation(node.expression), rewriting.checker) || !isTextKey(node.argumentExpression, rewriting.checker)) {
    return null;
  }
  return ts.factory.updateElementAccessExpression(node, visited(node.expression, rewriting), call("keyOf", [visited(node.argumentExpression, rewriting)]));
}

function entryTypeOf(type: ts.Type | undefined, checker: ts.TypeChecker): ts.Type | undefined {
  return type && checker.getIndexTypeOfType(type, ts.IndexKind.Number);
}

function rewriteListWithGaps(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!ts.isArrayLiteralExpression(node)) {
    return null;
  }
  const hasGaps = node.elements.some(function mayBeNothing(element) {
    return !ts.isSpreadElement(element) && canBeNothing(rewriting.checker.getTypeAtLocation(element));
  });
  if (!hasGaps) {
    return null;
  }
  const values = node.elements.map(function valueOf(element) {
    return visited(element, rewriting);
  });
  const wanted = entryTypeOf(rewriting.checker.getContextualType(node), rewriting.checker);
  if (wanted !== undefined && (wanted.flags & ts.TypeFlags.Unknown) !== 0) {
    return call("cacheKeys", values);
  }
  return call("withoutGaps", values);
}

function rewriteNumberKey(node: ts.Node, rewriting: Rewriting): ts.Node | null {
  if (!ts.isPropertyAssignment(node) || !ts.isStringLiteral(node.name) || !WHOLE_NUMBER.test(node.name.text)) {
    return null;
  }
  return ts.factory.createPropertyAssignment(ts.factory.createComputedPropertyName(ts.factory.createNumericLiteral(node.name.text)), visited(node.initializer, rewriting));
}

const REWRITES: Rewrite[] = [rewriteCondition, rewriteEitherOr, rewriteBits, rewriteAssign, rewritePushOfList, rewriteCall, rewriteLookup, rewriteListWithGaps, rewriteNumberKey];

function isUnsupportedCall(node: ts.Node): boolean {
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && UNSUPPORTED_METHODS.indexOf(node.expression.name.text) !== -1;
}

function makesListWithGaps(node: ts.Node, checker: ts.TypeChecker): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "map") {
    return false;
  }
  const entry = entryTypeOf(checker.getTypeAtLocation(node), checker);
  return entry !== undefined && canBeNothing(entry) && LISTS_READ_BY_PLACE.indexOf(nameOf(topStatementOf(node) as Declaration)) === -1;
}

function hidesSupport(node: ts.Node): boolean {
  if (!ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node) && !ts.isVariableDeclaration(node) && !ts.isParameter(node)) {
    return false;
  }
  return node.name !== undefined && ts.isIdentifier(node.name) && SUPPORT_NAMES.indexOf(node.name.text) !== -1;
}

function noteProblem(node: ts.Node, rewriting: Rewriting): void {
  if (hidesSupport(node)) {
    rewriting.problems.push(placeOf(node) + " uses the name of a function in rules-support.lua");
  }
  if (ts.isRegularExpressionLiteral(node)) {
    rewriting.problems.push(placeOf(node) + " uses a regular expression; add a hand translation");
  }
  if (ts.isBinaryExpression(node) && OTHER_BIT_OPERATORS.indexOf(node.operatorToken.kind) !== -1) {
    rewriting.problems.push(placeOf(node) + " uses a bit operator other than &");
  }
  if (isUnsupportedCall(node)) {
    rewriting.problems.push(placeOf(node) + " calls a function Lua has no match for");
  }
  if (makesListWithGaps(node, rewriting.checker)) {
    rewriting.problems.push(placeOf(node) + " makes a list that may hold nothing in places");
  }
}

function rewritten(statement: ts.Statement, checker: ts.TypeChecker, problems: string[]): ts.Statement {
  const result = ts.transform<ts.Node>(statement, [function rewriteWith(context) {
    const rewriting: Rewriting = { checker: checker, problems: problems, visit: visit };
    function visit(node: ts.Node): ts.Node {
      if (ts.isTypeNode(node)) {
        return node;
      }
      noteProblem(node, rewriting);
      for (const rewrite of REWRITES) {
        const changed = rewrite(node, rewriting);
        if (changed !== null) {
          return changed;
        }
      }
      return ts.visitEachChild(node, visit, context);
    }
    return visit;
  }]);
  return result.transformed[0] as ts.Statement;
}

function sameCode(first: string, second: string): boolean {
  return first.replace(/\s+/g, " ").trim() === second.replace(/\s+/g, " ").trim();
}

function handTranslationOf(declaration: Declaration): string | null {
  const fileName = siteFileName(declaration.getSourceFile());
  for (const translation of HAND_TRANSLATIONS) {
    if (translation.file === fileName && translation.name === nameOf(declaration)) {
      if (!sameCode(translation.original, declaration.getText())) {
        throw new Error(translation.name + " in " + translation.file + " changed; update its hand translation");
      }
      return translation.lua;
    }
  }
  return null;
}

function printed(node: ts.Node, file: ts.SourceFile): string {
  return ts.createPrinter().printNode(ts.EmitHint.Unspecified, node, file);
}

function declarationText(declaration: Declaration, rules: Rules, problems: string[]): string {
  if (!rules.needed.has(declaration)) {
    return "";
  }
  if (isLeftOut(declaration)) {
    return "export function " + nameOf(declaration) + "(...values: any[]): any { return needsQuestie(\"" + nameOf(declaration) + "\"); }";
  }
  const byHand = handTranslationOf(declaration);
  if (byHand !== null) {
    return byHand;
  }
  return printed(rewritten(declaration, rules.checker, problems), declaration.getSourceFile());
}

function isNeededImport(specifier: ts.ImportSpecifier, rules: Rules): boolean {
  return declaredIn(specifier.name, rules.checker).some(function isNeeded(declaration) {
    return rules.needed.has(declaration);
  });
}

function importText(statement: ts.ImportDeclaration, rules: Rules): string {
  const clause = statement.importClause;
  if (statement.getText().startsWith("import type ")) {
    return statement.getText();
  }
  if (clause?.namedBindings === undefined || !ts.isNamedImports(clause.namedBindings)) {
    return "";
  }
  const names = clause.namedBindings.elements.filter(function isKept(specifier) {
    return isNeededImport(specifier, rules);
  }).map(function textOf(specifier) { return specifier.getText(); });
  if (names.length === 0) {
    return "";
  }
  return "import { " + names.join(", ") + " } from " + statement.moduleSpecifier.getText() + ";";
}

function isTypeStatement(statement: ts.Statement): boolean {
  return ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isModuleDeclaration(statement);
}

function statementText(statement: ts.Statement, rules: Rules, problems: string[]): string {
  if (ts.isImportDeclaration(statement)) {
    return importText(statement, rules);
  }
  if (isDeclaration(statement)) {
    return declarationText(statement, rules, problems);
  }
  if (isTypeStatement(statement)) {
    return statement.getText();
  }
  return "";
}

function entryText(): string {
  const fileNames = Object.keys(RULE_ENTRIES);
  return fileNames.map(function exportsOf(fileName) {
    return "export { " + RULE_ENTRIES[fileName].join(", ") + " } from \"./" + fileName + "\";";
  }).join("\n");
}

function siteFiles(rules: Rules): ts.SourceFile[] {
  return rules.program.getSourceFiles().filter(function isFromSite(file) {
    return siteFileName(file) !== null;
  });
}

function namesOfNeededFiles(rules: Rules): string[] {
  const names = new Set<string>([ENTRY_FILE]);
  for (const statement of rules.needed) {
    names.add(siteFileName(statement.getSourceFile()) as string);
  }
  return Array.from(names);
}

function neededSources(rules: Rules): Record<string, string> {
  const problems: string[] = [];
  const sources: Record<string, string> = { [ENTRY_FILE]: entryText(), [SUPPORT_TYPES_FILE]: SUPPORT_TYPES };
  for (const file of siteFiles(rules)) {
    sources[siteFileName(file) as string] = file.statements.map(function textOf(statement) {
      return statementText(statement, rules, problems);
    }).concat(["export {};"]).join("\n");
  }
  if (problems.length > 0) {
    throw new Error("The gear rules use code the translation can't handle:\n" + problems.join("\n"));
  }
  return sources;
}

function errorsIn(fileNames: string[], diagnostics: readonly ts.Diagnostic[]): string[] {
  return diagnostics.filter(function isErrorThere(diagnostic) {
    return diagnostic.category === ts.DiagnosticCategory.Error && (diagnostic.file === undefined || fileNames.indexOf(diagnostic.file.fileName) !== -1);
  }).map(function messageOf(diagnostic) {
    return (diagnostic.file?.fileName || "") + " " + ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  });
}

function bundled(rules: Rules): string {
  const options: tstl.CompilerOptions = Object.assign({
    luaTarget: tstl.LuaTarget.Universal,
    luaLibImport: tstl.LuaLibImportKind.RequireMinimal,
    luaBundle: "rules.lua",
    luaBundleEntry: ENTRY_FILE,
    noHeader: true
  }, COMPILER_OPTIONS, { strict: false });
  const result = tstl.transpileVirtualProject(neededSources(rules), options);
  const errors = errorsIn(namesOfNeededFiles(rules), result.diagnostics);
  if (errors.length > 0) {
    throw new Error("Translating the gear rules failed:\n" + errors.join("\n"));
  }
  const files = result.transpiledFiles.filter(function hasLua(file) { return file.lua !== undefined; });
  if (files.length !== 1) {
    throw new Error("Expected one Lua file, got " + files.length);
  }
  return files[0].lua as string;
}

function withStableSort(lua: string): string {
  if (lua.split(TRANSLATED_SORT).length !== 2) {
    throw new Error("The translator sorts in another way than expected; check that equal rows still keep their order");
  }
  return lua.replace(TRANSLATED_SORT, "        stableSort(self, compareFn)");
}

function checkMethods(lua: string): string {
  const left = lua.split("\n").filter(function callsMethod(line) { return UNTRANSLATED_METHOD.test(line); });
  if (left.length > 0) {
    throw new Error("The translator lost a type and left these calls as they were:\n" + left.join("\n"));
  }
  return lua;
}

function withPauses(lua: string): string {
  let pausing = lua;
  for (const name of PAUSING_FUNCTIONS) {
    const parts = pausing.split(new RegExp("(local function " + name + "\\([^)]*\\)\\n)"));
    if (parts.length !== 3) {
      throw new Error("The translator has no " + name + " to pause in any more");
    }
    pausing = parts[0] + parts[1] + "    breathe()\n" + parts[2];
  }
  return pausing;
}

function interfaceOf(property: ts.Symbol | undefined): string | null {
  for (const declaration of property?.declarations || []) {
    if (ts.isInterfaceDeclaration(declaration.parent)) {
      return declaration.parent.name.text;
    }
  }
  return null;
}

function nameRead(node: ts.Node): string {
  if (ts.isBindingElement(node)) {
    return (node.propertyName || node.name).getText();
  }
  return (node as ts.PropertyAccessExpression).name.text;
}

function propertyRead(node: ts.Node, checker: ts.TypeChecker): ts.Symbol | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return checker.getSymbolAtLocation(node.name);
  }
  if (ts.isBindingElement(node)) {
    return checker.getTypeAtLocation(node.parent).getProperty(nameRead(node));
  }
  return undefined;
}

function noteReads(node: ts.Node, reads: Map<string, Set<string>>, checker: ts.TypeChecker): void {
  const property = propertyRead(node, checker);
  const owner = interfaceOf(property);
  if (owner !== null) {
    reads.set(owner, (reads.get(owner) || new Set<string>()).add(nameRead(node)));
  }
  ts.forEachChild(node, function noteChild(child) { noteReads(child, reads, checker); });
}

function readsOf(rules: Rules): Map<string, Set<string>> {
  const reads = new Map<string, Set<string>>();
  for (const statement of rules.needed) {
    if (!isLeftOut(statement)) {
      noteReads(statement, reads, rules.checker);
    }
  }
  return reads;
}

function luaOf(rules: Rules): string {
  return [
    "local _, addon = ...",
    fs.readFileSync(SUPPORT_FILE, "utf8").replaceAll("\r\n", "\n").trimEnd(),
    "local function loadRules(...)",
    withPauses(withStableSort(checkMethods(bundled(rules)))).trimEnd(),
    "end",
    "addon.rules = loadRules()",
    "addon.ruleData = window",
    ""
  ].join("\n");
}

export function gearRules(): GearRules {
  const rules = neededRules();
  return { lua: luaOf(rules), reads: readsOf(rules) };
}

function main(): void {
  const target = process.argv[2];
  if (!target) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  fs.writeFileSync(target, gearRules().lua);
  console.log("Wrote " + target);
}

if (import.meta.main) {
  main();
}
