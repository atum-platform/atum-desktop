import { readFileSync } from 'node:fs'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// Restart shows T3's "running tasks will be interrupted" warning while a send is in flight. Sends are counted by
// wrapping them in observeMessage; a send that bypasses it can be lost at restart with no warning.
const source = ts.createSourceFile(
  'main.ts',
  readFileSync(new URL('./main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true
)

function commandSites(kind: string) {
  const sites: ts.Node[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(source) === 'kind' &&
      ts.isStringLiteral(node.initializer) &&
      node.initializer.text === kind
    ) {
      sites.push(node)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  return sites
}

function insideObserveMessage(node: ts.Node) {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isCallExpression(at) && at.expression.getText(source) === 'observeMessage') {
      return true
    }
    if (ts.isFunctionDeclaration(at) || ts.isSourceFile(at)) {
      return false
    }
  }

  return false
}

describe('sends that a restart would interrupt', () => {
  it('counts an official app bot send for the interruption warning', () => {
    const sites = commandSites('sendAppBotMessage')

    expect(sites.length).toBeGreaterThan(0)
    for (const site of sites) {
      expect(insideObserveMessage(site)).toBe(true)
    }
  })
})
