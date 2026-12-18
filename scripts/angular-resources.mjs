import { readFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { parseTemplate } from '@angular/compiler';

/** Resolve external Angular templates at build time for the existing JIT/esbuild build. */
export const angularResources = {
  name: 'angular-resources',
  setup(build) {
    build.onLoad({ filter: /\.component\.ts$/ }, async (args) => {
      let contents = await readFile(args.path, 'utf8');
      const source = ts.createSourceFile(args.path, contents, ts.ScriptTarget.Latest, true);
      const edits = [];
      const visit = (node) => {
        if (
          ts.isPropertyAssignment(node) &&
          node.name.getText(source) === 'templateUrl' &&
          ts.isStringLiteral(node.initializer)
        ) {
          edits.push({
            start: node.getStart(source),
            end: node.end,
            relative: node.initializer.text,
          });
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      const watchFiles = [args.path];
      for (const edit of edits.sort((a, b) => b.start - a.start)) {
        const file = path.resolve(path.dirname(args.path), edit.relative);
        const template = await readFile(file, 'utf8');
        const parsed = parseTemplate(template, file);
        if (parsed.errors?.length) throw new Error(parsed.errors.map(String).join('\n'));
        contents =
          contents.slice(0, edit.start) +
          'template: ' +
          JSON.stringify(template) +
          contents.slice(edit.end);
        watchFiles.push(file);
      }
      return { contents, loader: 'ts', watchFiles };
    });
  },
};
