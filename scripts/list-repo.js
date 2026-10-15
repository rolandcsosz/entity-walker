const ts = require("typescript");
const path = require("path");
const fs = require("fs");

const ARRAY_PROTOS = new Set([
    "length",
    "toString",
    "toLocaleString",
    "pop",
    "push",
    "concat",
    "join",
    "reverse",
    "shift",
    "slice",
    "sort",
    "splice",
    "unshift",
    "indexOf",
    "lastIndexOf",
    "every",
    "some",
    "forEach",
    "map",
    "filter",
    "reduce",
    "reduceRight",
    "find",
    "findIndex",
    "fill",
    "copyWithin",
    "entries",
    "keys",
    "values",
    "includes",
    "flatMap",
    "flat",
    "at",
    "toReversed",
    "toSorted",
    "toSpliced",
    "with",
]);

function run() {
    const demoPath = path.resolve(__dirname, "./temp_demo.ts");
    const demoContent = `
import {
    EntityGraph,
    RepoGraph,
    EntityNode,
    EntityNodeList,
    RepoNode,
    RepoNodeList,
    EntityGraphMeta,
    RepoGraphMeta,
    TransactionGraph,
    RepoTransactionGraph,
    ValidRepo,
    RepoEntityConfig,
    RepoEntityGraphConfig,
} from "../src/index";
import { RepoCustomNode, RepoCustomNodeList, RepoEntityHandlers } from "../src/repo/types";
import { CustomGraph, Transaction, Subcategory } from "../tests/types";
import { OpenApiGraphDef } from "../tests/repo/openapiClientGraph.test";
import { Transaction as OpenApiTransaction } from "../tests/repo/generated/client";

export type ConcreteEntityGraph = EntityGraph<CustomGraph>;
export type ConcreteEntityTxGraph = TransactionGraph<CustomGraph>;
export type ConcreteRepoGraph = RepoGraph<CustomGraph>;
export type ConcreteRepoTxGraph = RepoTransactionGraph<CustomGraph>;
export type ConcreteTransactionNode = EntityNode<CustomGraph, Transaction>;
export type ConcreteSubcategoryNode = EntityNode<CustomGraph, Subcategory>;
export type ConcreteTransactionNodeList = EntityNodeList<CustomGraph, Transaction>;
export type ConcreteRepoTransactionNode = RepoNode<CustomGraph, Transaction>;
export type ConcreteRepoTransactionNodeList = RepoNodeList<CustomGraph, Transaction>;
export type ConcreteOpenApiGraph = RepoGraph<OpenApiGraphDef>;
export type ConcreteOpenApiTransactionNode = RepoCustomNode<OpenApiGraphDef, OpenApiTransaction>;
export type ConcreteOpenApiTransactionNodeList = RepoCustomNodeList<OpenApiGraphDef, OpenApiTransaction>;
export type ConcreteCoreMeta = EntityGraphMeta<CustomGraph>;
export type ConcreteRepoMeta = RepoGraphMeta<CustomGraph>;
export type ConcreteValidRepo = ValidRepo<CustomGraph>;
export type ConcreteSubcategoryRepoConfig = RepoEntityGraphConfig<CustomGraph, Subcategory>;
export type ConcreteSubcategoryEntityConfig = RepoEntityConfig<Subcategory>;
export type ConcreteSubcategoryRepoHandlers = RepoEntityHandlers<Subcategory>;
`;

    fs.writeFileSync(demoPath, demoContent, "utf-8");

    try {
        const indexPath = path.resolve(__dirname, "../src/index.ts");
        const typesPath = path.resolve(__dirname, "../tests/types.ts");

        const program = ts.createProgram([indexPath, typesPath, demoPath], {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.CommonJS,
        });
        const checker = program.getTypeChecker();
        const sourceFile = program.getSourceFile(indexPath);
        const demoFile = program.getSourceFile(demoPath);

        if (!sourceFile || !demoFile) {
            console.error("Could not load source files");
            return;
        }

        console.log("\n================================================================================");
        console.log("             Entity-Walker Concrete Signatures (CustomGraph Example)             ");
        console.log("================================================================================\n");

        console.log("📦 EXPORTED FUNCTIONS");
        console.log("--------------------------------------------------------------------------------");
        const symbol = checker.getSymbolAtLocation(sourceFile);
        if (symbol) {
            const exports = checker.getExportsOfModule(symbol);
            for (const exp of exports) {
                const name = exp.getName();
                const decl = exp.valueDeclaration || (exp.declarations && exp.declarations[0]);
                if (!decl) continue;

                const type = checker.getTypeOfSymbolAtLocation(exp, decl);
                const callSignatures = type.getCallSignatures();

                for (const sig of callSignatures) {
                    let sigStr = checker.signatureToString(
                        sig,
                        decl,
                        ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowType,
                    );
                    sigStr = cleanTypeString(sigStr);
                    console.log(` • ${name}${sigStr}`);
                }
            }

            console.log("\n📦 EXPORTED TYPES & INTERFACES");
            console.log("--------------------------------------------------------------------------------");
            for (const reexport of exports) {
                const name = reexport.getName();
                // `export type { X } from "..."` re-exports are alias symbols: resolve to the real declaration
                const exp = reexport.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(reexport) : reexport;
                const decl = exp.declarations && exp.declarations[0];
                if (!decl || (!ts.isTypeAliasDeclaration(decl) && !ts.isInterfaceDeclaration(decl))) continue;

                const type = checker.getDeclaredTypeOfSymbol(exp);
                let typeStr = checker.typeToString(type, decl, ts.TypeFormatFlags.NoTruncation);
                typeStr = cleanTypeString(typeStr);
                console.log(` • ${name}: ${typeStr}`);
            }
        }

        console.log("\n📦 INSTANTIATED CONCRETE GRAPH & NODE SIGNATURES (CustomGraph)");
        console.log("--------------------------------------------------------------------------------");

        const targets = [
            { name: "ConcreteEntityGraph", title: "EntityGraph<CustomGraph> (Entity Graph)" },
            { name: "ConcreteEntityTxGraph", title: "TransactionGraph<CustomGraph> (Entity Transaction Graph)" },
            { name: "ConcreteRepoGraph", title: "RepoGraph<CustomGraph> (Repo-Bound Graph)" },
            { name: "ConcreteRepoTxGraph", title: "RepoTransactionGraph<CustomGraph> (Repo Transaction Graph)" },
            {
                name: "ConcreteTransactionNode",
                title: "EntityNode<CustomGraph, Transaction> (Transaction Node & Relationships)",
            },
            {
                name: "ConcreteSubcategoryNode",
                title: "EntityNode<CustomGraph, Subcategory> (Subcategory Node & Relationships)",
            },
            {
                name: "ConcreteTransactionNodeList",
                title: "EntityNodeList<CustomGraph, Transaction> (Transaction Node List)",
                isList: true,
            },
            {
                name: "ConcreteRepoTransactionNode",
                title: "RepoNode<CustomGraph, Transaction> (Repo Transaction Node & Relationships)",
            },
            {
                name: "ConcreteRepoTransactionNodeList",
                title: "RepoNodeList<CustomGraph, Transaction> (Repo Transaction Node List)",
                isList: true,
            },
            { name: "ConcreteOpenApiGraph", title: "RepoGraph<OpenApiGraphDef> (OpenAPI Graph)" },
            {
                name: "ConcreteOpenApiTransactionNode",
                title: "RepoCustomNode<OpenApiGraphDef, Transaction> (OpenAPI Custom Transaction Node)",
            },
            {
                name: "ConcreteOpenApiTransactionNodeList",
                title: "RepoCustomNodeList<OpenApiGraphDef, Transaction> (OpenAPI Custom Transaction Node List)",
                isList: true,
            },
            { name: "ConcreteCoreMeta", title: "EntityGraphMeta<CustomGraph> (Entity Graph Meta)" },
            { name: "ConcreteRepoMeta", title: "RepoGraphMeta<CustomGraph> (Repo Graph Meta)" },
            { name: "ConcreteValidRepo", title: "ValidRepo<CustomGraph> (Repo Graph Config)" },
            {
                name: "ConcreteSubcategoryRepoConfig",
                title: "RepoEntityGraphConfig<CustomGraph, Subcategory> (Graph Entity Repo Config)",
            },
            { name: "ConcreteSubcategoryEntityConfig", title: "RepoEntityConfig<Subcategory> (Entity Repo Config)" },
            {
                name: "ConcreteSubcategoryRepoHandlers",
                title: "RepoEntityHandlers<Subcategory> (Entity Repo Handlers)",
            },
        ];

        for (const target of targets) {
            printTypeDetailsFromDemo(checker, demoFile, target.name, target.title, target.isList);
        }
    } finally {
        if (fs.existsSync(demoPath)) {
            fs.unlinkSync(demoPath);
        }
    }
}

function cleanTypeString(str) {
    return str
        .replace(/import\("[^"]+"\)\./g, "")
        .replace(/\/Users\/[^\s"]+/g, "")
        .replace(
            /Entities<\{\s*transaction:\s*Transaction;\s*subcategory:\s*Subcategory;\s*mainCategory:\s*MainCategory;\s*expenseType:\s*ExpenseType;\s*incomeType:\s*IncomeType;\s*\}>/g,
            "Entities<Schema>",
        )
        .replace(
            /\{\s*transaction:\s*Transaction;\s*subcategory:\s*Subcategory;\s*mainCategory:\s*MainCategory;\s*expenseType:\s*ExpenseType;\s*incomeType:\s*IncomeType;\s*\}\[Key\]/g,
            "Schema[Key]",
        )
        .replace(/RepoEntityHandlers<(\w+)>\s*&\s*\{[\s\S]*?\}/g, "RepoEntityConfig<$1>");
}

function printTypeDetailsFromDemo(checker, demoFile, aliasName, title, isList = false) {
    let symbol = null;
    function visit(node) {
        if (ts.isTypeAliasDeclaration(node) && node.name.text === aliasName) {
            symbol = node.symbol;
        }
        ts.forEachChild(node, visit);
    }
    visit(demoFile);

    if (!symbol) return;

    const decl = symbol.declarations && symbol.declarations[0];
    if (!decl) return;

    console.log(`\n• ${title}`);

    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const properties = checker.getPropertiesOfType(type);

    for (const prop of properties) {
        const propName = prop.getName();
        if (propName.startsWith("__@") || (isList && ARRAY_PROTOS.has(propName))) {
            continue;
        }

        const propType = checker.getTypeOfSymbolAtLocation(prop, decl);
        const sigs = propType.getCallSignatures();

        if (sigs.length > 0) {
            for (const sig of sigs) {
                let sigStr = checker.signatureToString(
                    sig,
                    decl,
                    ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowType,
                );
                sigStr = cleanTypeString(sigStr);
                console.log(`   ├─ .${propName}${sigStr}`);
            }
        } else {
            let propTypeStr = checker.typeToString(propType, decl, ts.TypeFormatFlags.NoTruncation);
            propTypeStr = cleanTypeString(propTypeStr);
            console.log(`   ├─ .${propName}: ${propTypeStr}`);
        }
    }
}

run();
