import { checkConsistency, conditionalBranches, LIMITS, placedPropertyNames, propertySchemaAt, repeatedPropertyNames, schemaMatches, clearSchemaMatchCache, validateDefinition } from '../src/index.js'
import { describe, expect, it } from 'vitest'

describe('conditional branches', () => {
  const animal = {
    type: 'object',
    properties: { animal: { enum: ['Cat', 'Fish'] } },
    allOf: [
      { if: { properties: { animal: { const: 'Cat' } } }, then: { properties: { food: { type: 'string', enum: ['meat'] } }, required: ['food'] } },
      {
        if: { properties: { animal: { const: 'Fish' } } },
        then: { properties: { food: { enum: ['worms'] }, water: { enum: ['lake'] } }, required: ['water'] },
        else: { properties: { note: { type: 'string' } } },
      },
    ],
  }

  it('records then-added properties and else arms', () => {
    const branches = conditionalBranches(animal)
    const food = branches.filter((branch) => branch.name === 'food' && branch.parent === '')
    expect(food).toHaveLength(2)
    expect(food.every((branch) => branch.added)).toBe(true)
    expect(branches.find((branch) => branch.name === 'water')?.required).toBe(true)
    expect(branches.find((branch) => branch.name === 'note')?.negate).toBe(true)
    expect(branches.find((branch) => branch.name === 'animal')).toBeUndefined()
  })

  it('follows a local $ref inside then', () => {
    const schema = {
      definitions: { food: { type: 'string', enum: ['meat'] } },
      type: 'object',
      properties: { animal: { const: 'Cat' } },
      allOf: [{ if: { properties: { animal: { const: 'Cat' } } }, then: { properties: { food: { $ref: '#/definitions/food' } } } }],
    }
    const food = conditionalBranches(schema).find((branch) => branch.name === 'food')
    expect(food?.schema.enum).toEqual(['meat'])
  })

  it('places plain allOf properties and resolves the first schema', () => {
    const schema = {
      type: 'object',
      allOf: [
        { properties: { lorem: { type: ['string', 'boolean'], default: true } } },
        { properties: { lorem: { type: 'boolean' }, ipsum: { type: 'string' } } },
      ],
    }
    expect(placedPropertyNames(schema)).toEqual(['lorem', 'ipsum'])
    expect(placedPropertyNames({ then: { properties: { later: { type: 'string' } } } })).toEqual(['later'])
    expect(placedPropertyNames({ else: { properties: { other: { type: 'string' } } } })).toEqual(['other'])
    expect(propertySchemaAt(schema, 'lorem')?.default).toBe(true)
    expect(propertySchemaAt(schema, 'ipsum')?.type).toBe('string')
  })

  it('warns that an alt widget is shown as a date input and that a root ui:field is custom', () => {
    const alt = checkConsistency({
      dataSchema: { type: 'object', properties: { when: { type: 'string', format: 'date', title: 'When' } } },
      uiSchema: { when: { 'ui:widget': 'alt-date' } },
    })
    expect(alt.warnings).toContainEqual({
      level: 'warning',
      code: 'ALT_WIDGET',
      pointer: '/when',
      message: 'Widget "alt-date" is shown as a date input',
    })
    expect(alt.tier).toBe('B')
    const custom = checkConsistency({
      dataSchema: { type: 'object', properties: { lat: { type: 'number' }, lon: { type: 'number' } } },
      uiSchema: { 'ui:field': 'geo' },
    })
    expect(custom.tier).toBe('B')
    expect(custom.findings).toContainEqual({
      tier: 'B',
      pointer: '',
      keyword: 'ui:field',
      message: 'Field "geo" is custom',
    })
    expect(custom.warnings).toContainEqual({
      level: 'warning',
      code: 'UNKNOWN_UI_FIELD',
      pointer: '',
      message: 'Field "geo" is not available',
    })
  })

  it('stops on a cyclic allOf', () => {
    const schema: Record<string, unknown> = { allOf: [] }
    ;(schema.allOf as unknown[]).push(schema)
    expect(placedPropertyNames(schema)).toEqual([])
    expect(propertySchemaAt(schema, 'name')).toBeUndefined()
    expect(conditionalBranches(schema)).toEqual([])
    const viaElse: Record<string, unknown> = {}
    viaElse.else = viaElse
    expect(placedPropertyNames(viaElse)).toEqual([])
    expect(conditionalBranches(viaElse)).toEqual([])
    const viaThen: Record<string, unknown> = {}
    viaThen.then = viaThen
    expect(placedPropertyNames(viaThen)).toEqual([])
    expect(conditionalBranches(viaThen)).toEqual([])
    const viaItems: Record<string, unknown> = {}
    viaItems.items = viaItems
    expect(conditionalBranches(viaItems)).toEqual([])
    const viaProperty: Record<string, unknown> = { properties: {} }
    ;(viaProperty.properties as Record<string, unknown>).a = viaProperty
    expect(conditionalBranches(viaProperty)).toEqual([])
  })

  it('places a property nested at the depth ceiling and ignores non-objects', () => {
    let leaf: Record<string, unknown> = { properties: { deep: { type: 'string' } } }
    for (let level = 0; level < 32; level += 1) leaf = { allOf: [leaf] }
    expect(placedPropertyNames(leaf)).toEqual(['deep'])
    let arm: Record<string, unknown> = { allOf: [{ if: { const: 1 }, then: { properties: { deep: { type: 'string' } } } }] }
    for (let level = 0; level < 32; level += 1) arm = { allOf: [arm] }
    expect(conditionalBranches(arm).some((branch) => branch.name === 'deep')).toBe(true)
    expect(placedPropertyNames(null)).toEqual([])
    expect(propertySchemaAt(1, 'a')).toBeUndefined()
    expect(conditionalBranches('no')).toEqual([])
    const again = conditionalBranches(animal)
    expect(conditionalBranches(animal)).toBe(again)
  })

  it('keeps declared properties, follows items, and resolves each $ref', () => {
    const declared = {
      type: 'object',
      properties: { food: { type: 'string' } },
      allOf: [{ if: { const: 1 }, then: { properties: { food: { enum: ['a'] } } } }],
    }
    expect(conditionalBranches(declared).find((branch) => branch.name === 'food')?.added).toBe(false)
    const nested = {
      properties: {
        bag: {
          properties: { kind: { const: 'a' } },
          allOf: [
            {
              if: { properties: { kind: { const: 'a' } }, required: ['kind'] },
              then: { properties: { extra: { type: 'string' } } },
            },
          ],
        },
      },
    }
    expect(conditionalBranches(nested).find((branch) => branch.name === 'extra')?.parent).toBe('/bag')
    const items = {
      items: { allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }] },
    }
    expect(conditionalBranches(items).find((branch) => branch.name === 'extra')?.parent).toBe('/*')
    expect(conditionalBranches({ allOf: [{ then: { properties: { extra: { type: 'string' } } } }] })).toEqual([])
    const flags = conditionalBranches({
      allOf: [{ if: { const: 1 }, then: { properties: { flag: true, extra: { type: 'string' } }, required: [1, 'extra'] } }],
    })
    expect(flags.map((branch) => branch.name)).toEqual(['extra'])
    expect(flags[0]?.required).toBe(true)
    expect(conditionalBranches({ allOf: [{ $ref: '#/missing' }] })).toEqual([])
    const missing = conditionalBranches({
      allOf: [{ if: { const: 1 }, then: { properties: { food: { $ref: '#/missing' } } } }],
    })
    expect(missing[0]?.schema).toEqual({ $ref: '#/missing' })
    const shared = {
      definitions: { food: { type: 'string', enum: ['meat'] } },
      properties: {
        a: {
          allOf: [
            {
              if: { const: 1 },
              then: { properties: { food: { $ref: '#/definitions/food' }, water: { $ref: '#/definitions/food' } } },
            },
          ],
        },
        b: { allOf: [{ if: { const: 1 }, then: { properties: { food: { $ref: '#/definitions/food' } } } }] },
      },
    }
    const branches = conditionalBranches(shared)
    expect(branches.filter((branch) => branch.name === 'food').map((branch) => branch.parent).sort()).toEqual(['/a', '/b'])
    expect(branches.find((branch) => branch.name === 'water')?.schema.enum).toEqual(['meat'])
    const repeated = {
      definitions: {
        inner: { allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }] },
        arm: { if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } },
        box: { type: 'object', properties: { name: { type: 'string' } } },
        props: { properties: { food: { type: 'string' } } },
      },
      properties: {
        a: { $ref: '#/definitions/inner' },
        b: { $ref: '#/definitions/inner' },
        c: { allOf: [{ $ref: '#/definitions/arm' }] },
        d: { allOf: [{ $ref: '#/definitions/arm' }] },
        e: { allOf: [{ $ref: '#/definitions/box' }] },
        f: { allOf: [{ if: { const: 1 }, then: { properties: { item: { $ref: '#/definitions/box' } } } }] },
        g: { allOf: [{ if: { const: 1 }, then: { $ref: '#/definitions/props' } }] },
        h: { allOf: [{ if: { const: 1 }, then: { $ref: '#/definitions/props' } }] },
      },
    }
    const again = conditionalBranches(repeated)
    expect(again.filter((branch) => branch.name === 'extra').map((branch) => branch.parent).sort()).toEqual(['/a', '/b', '/c', '/d'])
    expect(again.find((branch) => branch.parent === '/f' && branch.name === 'item')?.schema.type).toBe('object')
    expect(again.filter((branch) => branch.name === 'food').map((branch) => branch.parent).sort()).toEqual(['/g', '/h'])
    expect(
      placedPropertyNames({
        definitions: {
          a: { properties: { a: { type: 'string' } } },
          b: { properties: { b: { type: 'string' } } },
        },
        allOf: [{ $ref: '#/definitions/a' }, { $ref: '#/definitions/b' }],
      }),
    ).toEqual(['a', 'b'])
    expect(propertySchemaAt({ properties: { flag: true } }, 'flag')).toBeUndefined()
    expect(propertySchemaAt({ properties: { food: { $ref: '#/missing' } } }, 'food')).toEqual({ $ref: '#/missing' })
    expect(
      propertySchemaAt(
        { definitions: { food: { type: 'string', enum: ['meat'] } }, properties: { food: { $ref: '#/definitions/food' } } },
        'food',
      )?.enum,
    ).toEqual(['meat'])
  })

  it('does not share a result across different schemas', () => {
    const left = conditionalBranches(animal)
    const right = conditionalBranches({ type: 'object', properties: { name: { type: 'string' } } })
    expect(left.length).toBeGreaterThan(0)
    expect(right).toEqual([])
  })
})

describe('schemaMatches', () => {
  it('uses the schema and the host regExp as separate cache keys', () => {
    clearSchemaMatchCache()
    const schema = { type: 'string', pattern: '^[0-9]+$' }
    const good = (pattern: string, flags: string) => new RegExp(pattern, flags)
    const bad = () => new RegExp('$a')
    expect(schemaMatches(schema, '12', { regExp: good })).toBe(true)
    expect(schemaMatches(schema, '12', { regExp: bad })).toBe(false)
    expect(schemaMatches({ const: 1 }, 1)).toBe(true)
    expect(schemaMatches({ const: 1 }, 2)).toBe(false)
  })

  it('checks byte size before compiling', () => {
    const regExp = () => {
      throw new Error('compiled')
    }
    const schema = { pattern: '^a$', pad: 'x'.repeat(LIMITS.maxSchemaBytes) }
    expect(schemaMatches(schema, 'a', { regExp })).toBe('unchecked')
  })

  it('returns unchecked for fragments that are not objects or cannot be compiled', () => {
    expect(schemaMatches(1, 1)).toBe('unchecked')
    expect(schemaMatches({ pattern: '[' }, 'a')).toBe('unchecked')
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(schemaMatches(cycle, {})).toBe('unchecked')
    expect(schemaMatches({ gone: undefined }, 1)).toBe('unchecked')
    expect(schemaMatches({ unexpectedKeyword: true }, {})).toBe('unchecked')
  })

  it('rejects a boolean schema, an oversized schema, and an unsafe property name', () => {
    expect(schemaMatches(true, 1)).toBe('unchecked')
    expect(schemaMatches(false, 1)).toBe('unchecked')
    const overhead = JSON.stringify({ const: 'a', description: '' }).length
    const description = 'x'.repeat(LIMITS.maxSchemaBytes - overhead)
    expect(schemaMatches({ const: 'a', description }, 'a')).toBe(true)
    expect(schemaMatches({ const: 'a', description: `${description}x` }, 'a')).toBe('unchecked')
    expect(schemaMatches({ properties: { constructor: { const: 1 } } }, { constructor: 1 })).toBe('unchecked')
    clearSchemaMatchCache()
    expect(schemaMatches({ type: 'string', description: undefined }, 'a')).toBe('unchecked')
  })

  it('keeps Ajv strict flags that would change the match', () => {
    expect(schemaMatches({ type: ['string', 'number'] }, 'a')).toBe(true)
    expect(schemaMatches({ type: ['string', 'number'] }, true)).toBe(false)
    expect(schemaMatches({ required: ['a'] }, {})).toBe(false)
    expect(schemaMatches({ type: 'number' }, '1')).toBe(false)
    expect(schemaMatches({ type: 'object', required: ['a'], properties: { a: { default: 1 } } }, {})).toBe(false)
    expect(schemaMatches({ type: 'object', additionalProperties: false, properties: { a: true } }, { a: 1, b: 2 })).toBe(false)
    expect(schemaMatches({ type: 'string', format: 'email' }, 'a@b.c')).toBe(true)
    expect(schemaMatches({ type: 'string', format: 'email' }, 'nope')).toBe(false)
  })

  it('reuses a compiled fragment and evicts the oldest past the cache cap', () => {
    clearSchemaMatchCache()
    let calls = 0
    const regExp = (pattern: string, flags: string) => {
      calls += 1
      return new RegExp(pattern, flags)
    }
    const one = { type: 'string', pattern: '^a$' }
    expect(schemaMatches(one, 'a', { regExp })).toBe(true)
    expect(schemaMatches(one, 'a', { regExp })).toBe(true)
    expect(calls).toBe(1)
    calls = 0
    const bounded = (pattern: string, flags: string) => {
      calls += 1
      return new RegExp(pattern, flags)
    }
    for (let index = 0; index < LIMITS.validatorCacheSize; index += 1) {
      schemaMatches({ type: 'string', pattern: `^b{${index}}$` }, 'b', { regExp: bounded })
    }
    const afterCap = calls
    schemaMatches({ type: 'string', pattern: '^b{0}$' }, 'b', { regExp: bounded })
    expect(calls).toBe(afterCap)
    calls = 0
    const evicting = (pattern: string, flags: string) => {
      calls += 1
      return new RegExp(pattern, flags)
    }
    for (let index = 0; index <= LIMITS.validatorCacheSize; index += 1) {
      schemaMatches({ type: 'string', pattern: `^c{${index}}$` }, 'c', { regExp: evicting })
    }
    const filled = calls
    schemaMatches({ type: 'string', pattern: '^c{0}$' }, 'c', { regExp: evicting })
    expect(calls).toBe(filled + 1)
  })

  it('reports an unsafe key as unchecked', () => {
    const schema = Object.create(null) as Record<string, unknown>
    Object.defineProperty(schema, '__proto__', { value: { type: 'string' }, enumerable: true })
    schema.type = 'object'
    expect(schemaMatches(schema, {})).toBe('unchecked')
  })
})

describe('line conditionals and repeated allOf properties', () => {
  const line = {
    type: 'object',
    properties: {
      lines: {
        type: 'array',
        items: {
          type: 'object',
          properties: { kind: { type: 'string', enum: ['a', 'b'] } },
          allOf: [
            {
              if: { properties: { kind: { const: 'a' } }, required: ['kind'] },
              then: { properties: { extra: { type: 'string' } } },
            },
          ],
        },
      },
    },
  }

  it('reports the line warning from validateDefinition', () => {
    const defined = validateDefinition({ dataSchema: line, uiSchema: {} })
    expect(defined.warnings).toContainEqual({
      level: 'warning',
      code: 'LINE_CONDITIONAL',
      pointer: '/lines',
      message: 'Conditional fields inside a line are not shown',
    })
    expect(defined.tier).not.toBe('C')
  })

  it('warns for an array whose items only add the field through allOf or a $ref', () => {
    const throughAllOf = validateDefinition({
      dataSchema: {
        allOf: [
          {
            properties: {
              lines: {
                type: 'array',
                items: {
                  allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }],
                },
              },
            },
          },
        ],
      },
      uiSchema: {},
    })
    expect(throughAllOf.warnings).toContainEqual({
      level: 'warning',
      code: 'LINE_CONDITIONAL',
      pointer: '/allOf/0/lines',
      message: 'Conditional fields inside a line are not shown',
    })
    const throughRef = validateDefinition({
      dataSchema: {
        definitions: {
          row: {
            type: 'object',
            allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }],
          },
        },
        type: 'object',
        properties: { lines: { type: 'array', items: { $ref: '#/definitions/row' } } },
      },
      uiSchema: {},
    })
    expect(throughRef.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL' && warning.pointer === '/lines')).toBe(true)
    const definedArray = validateDefinition({
      dataSchema: {
        definitions: {
          lines: {
            type: 'array',
            items: { type: 'object', allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }] },
          },
        },
      },
      uiSchema: {},
    })
    expect(definedArray.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL' && warning.pointer === '/definitions/lines')).toBe(true)
    const inElse = validateDefinition({
      dataSchema: {
        type: 'object',
        else: {
          properties: {
            lines: {
              type: 'array',
              items: { type: 'object', allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }] },
            },
          },
        },
      },
      uiSchema: {},
    })
    expect(inElse.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL' && warning.pointer === '/else/lines')).toBe(true)
    const inThen = validateDefinition({
      dataSchema: {
        type: 'object',
        then: {
          properties: {
            lines: {
              type: 'array',
              items: { type: 'object', properties: { kind: { type: 'string' } }, allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }] },
            },
          },
        },
      },
      uiSchema: {},
    })
    expect(inThen.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL' && warning.pointer === '/then/lines')).toBe(true)
  })

  it('does not warn when the line has no added conditional field', () => {
    const requiredOnly = validateDefinition({
      dataSchema: {
        type: 'object',
        properties: {
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: { kind: { type: 'string' } },
              allOf: [{ if: { properties: { kind: { const: 'a' } }, required: ['kind'] }, then: { required: ['kind'] } }],
            },
          },
        },
      },
      uiSchema: {},
    })
    expect(requiredOnly.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL')).toBe(false)
    const nestedObject = validateDefinition({
      dataSchema: {
        type: 'object',
        properties: {
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                child: {
                  type: 'object',
                  allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }],
                },
              },
            },
          },
        },
      },
      uiSchema: {},
    })
    expect(nestedObject.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL')).toBe(false)
    const plain = validateDefinition({
      dataSchema: { type: 'object', properties: { title: { type: 'string' } } },
      uiSchema: {},
    })
    expect(plain.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL')).toBe(false)
    expect(validateDefinition({ dataSchema: { type: 'array' }, uiSchema: {} }).warnings.some((warning) => warning.code === 'LINE_CONDITIONAL')).toBe(false)
    const itemsOnObject = validateDefinition({
      dataSchema: {
        type: 'object',
        properties: { title: { type: 'string' } },
        items: { type: 'object', allOf: [{ if: { const: 1 }, then: { properties: { extra: { type: 'string' } } } }] },
      },
      uiSchema: {},
    })
    expect(itemsOnObject.warnings.some((warning) => warning.code === 'LINE_CONDITIONAL')).toBe(false)
    expect(validateDefinition({ dataSchema: { type: 'object', then: true, else: false, items: true }, uiSchema: {} }).warnings.some((warning) => warning.code === 'LINE_CONDITIONAL')).toBe(false)
  })

  it('warns and leaves tier B when allOf defines one property twice', () => {
    const schema = {
      type: 'object',
      additionalProperties: false,
      allOf: [
        { properties: { name: { type: 'string' } } },
        { properties: { name: { type: 'string', minLength: 1 }, note: { type: 'string' } } },
      ],
    }
    expect(repeatedPropertyNames(schema)).toEqual(['name'])
    expect(repeatedPropertyNames(null)).toEqual([])
    expect(repeatedPropertyNames({ allOf: [null, { properties: { name: { type: 'string' } } }, { properties: { name: { type: 'string' } } }] })).toEqual(['name'])
    const defined = validateDefinition({ dataSchema: schema, uiSchema: {} })
    expect(defined.tier).toBe('B')
    expect(defined.errors).toEqual([])
    expect(defined.warnings).toContainEqual({
      level: 'warning',
      code: 'DUPLICATE_PROPERTY',
      pointer: '/name',
      message: 'Property "name" is defined more than once. Only the first definition is shown',
    })
    expect(defined.tierFindings).toContainEqual({
      tier: 'B',
      pointer: '/name',
      keyword: 'allOf',
      message: 'Property "name" is defined more than once',
    })
    const once = validateDefinition({
      dataSchema: { type: 'object', additionalProperties: false, allOf: [{ properties: { name: { type: 'string' } } }] },
      uiSchema: {},
    })
    expect(once.tier).toBe('A')
    expect(once.warnings.some((warning) => warning.code === 'DUPLICATE_PROPERTY')).toBe(false)
    const conditional = {
      type: 'object',
      additionalProperties: false,
      properties: { animal: { enum: ['Cat', 'Fish'] } },
      allOf: [
        { if: { properties: { animal: { const: 'Cat' } }, required: ['animal'] }, then: { properties: { food: { type: 'string' } } } },
        { if: { properties: { animal: { const: 'Fish' } }, required: ['animal'] }, then: { properties: { food: { type: 'string' } } } },
      ],
    }
    expect(validateDefinition({ dataSchema: conditional, uiSchema: {} }).warnings.some((warning) => warning.code === 'DUPLICATE_PROPERTY')).toBe(false)
  })

  it('counts a property nested in properties, items, allOf, then, else, and definitions', () => {
    const nested = (pointer: string, schema: Record<string, unknown>) => {
      const defined = validateDefinition({ dataSchema: schema, uiSchema: {} })
      expect(defined.warnings.some((warning) => warning.code === 'DUPLICATE_PROPERTY' && warning.pointer === pointer)).toBe(true)
    }
    const dup = {
      allOf: [{ properties: { name: { type: 'string' } } }, { properties: { name: { type: 'string' } } }],
    }
    nested('/box/name', { type: 'object', properties: { box: { type: 'object', ...dup } } })
    nested('/*/name', { type: 'array', items: { type: 'object', ...dup } })
    nested('/allOf/0/box/name', { allOf: [{ properties: { box: { type: 'object', ...dup } } }] })
    nested('/then/box/name', { then: { properties: { box: { type: 'object', ...dup } } } })
    nested('/else/box/name', { else: { properties: { box: { type: 'object', ...dup } } } })
    nested('/definitions/box/name', { definitions: { box: { type: 'object', ...dup } } })
  })

  it('follows $ref when counting and stops on a cycle or past the depth ceiling', () => {
    const shared = {
      definitions: {
        part: { properties: { name: { type: 'string' } } },
        wrap: { $ref: '#/definitions/part' },
      },
      allOf: [{ $ref: '#/definitions/part' }, { $ref: '#/definitions/wrap' }],
    }
    expect(repeatedPropertyNames(shared)).toEqual(['name'])
    const loop: Record<string, unknown> = { properties: { name: { type: 'string' } }, allOf: [] }
    loop.allOf = [loop, loop]
    expect(repeatedPropertyNames(loop)).toEqual([])
    const deep = (levels: number) => {
      let leaf: Record<string, unknown> = {
        properties: { name: { type: 'string' } },
        allOf: [{ properties: { name: { type: 'string' } } }],
      }
      for (let level = 0; level < levels; level += 1) leaf = { allOf: [leaf] }
      return leaf
    }
    expect(repeatedPropertyNames(deep(31))).toEqual(['name'])
    expect(repeatedPropertyNames(deep(32))).toEqual([])
  })
})
