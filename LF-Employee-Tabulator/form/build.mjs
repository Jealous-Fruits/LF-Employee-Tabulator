import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const formDirectory = path.dirname(fileURLToPath(import.meta.url))
const sourcePath = path.join(formDirectory, 'form.ts')
const outputPath = path.resolve(formDirectory, '..', '..', 'form.js')
const source = await readFile(sourcePath, 'utf8')
const sourceFile = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true)

if (ts.isExternalModule(sourceFile)) {
  throw new Error('The Laserfiche form script must not use module imports or exports.')
}

const result = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
  },
  reportDiagnostics: true,
})
const errors = (result.diagnostics ?? []).filter(
  (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
)

if (errors.length > 0) {
  const formatHost = {
    getCanonicalFileName: (fileName) => fileName,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => ts.sys.newLine,
  }
  console.error(ts.formatDiagnosticsWithColorAndContext(errors, formatHost))
  process.exitCode = 1
} else {
  await writeFile(outputPath, result.outputText)
}
