# Schema format reference

Generated from the zod schemas in `@loomtiq/schema-core`. Do not edit by hand.

Format version 1 is released. A document with no `x-loomtiq` or `ui:loomtiq` is a plain draft-07 / rjsf pair and is treated as version 1. Migrations between released versions are not in this package.

Built-in virtual column pointers are `$select` and `$actions`. A host does not register them. `$actions` is the per-row actions column. A layout may place it, hide it, or omit it.

## x-loomtiq (root)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "version": {
      "type": "number",
      "const": 1
    },
    "type": {
      "type": "string",
      "enum": [
        "money",
        "decimal"
      ]
    },
    "scale": {
      "type": "integer",
      "minimum": 0,
      "maximum": 12
    },
    "signed": {
      "type": "boolean"
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "currencyPointer": {
      "type": "string",
      "format": "starts_with",
      "pattern": "^\\/.*"
    },
    "fixedRows": {
      "type": "boolean"
    },
    "messages": {
      "type": "object",
      "propertyNames": {
        "type": "string"
      },
      "additionalProperties": {
        "type": "string",
        "maxLength": 200
      }
    },
    "lookup": {
      "type": "object",
      "properties": {
        "source": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "valueColumn": {
          "type": "string",
          "minLength": 1
        },
        "filter": {
          "type": "object",
          "properties": {
            "column": {
              "type": "string",
              "minLength": 1
            },
            "fromPointer": {
              "type": "string",
              "format": "starts_with",
              "pattern": "^\\/.*"
            }
          },
          "required": [
            "column",
            "fromPointer"
          ],
          "additionalProperties": false
        },
        "allowFreeText": {
          "type": "boolean"
        }
      },
      "required": [
        "source",
        "valueColumn"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "version"
  ],
  "additionalProperties": false
}
```

## x-loomtiq (nested)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "type": {
      "type": "string",
      "enum": [
        "money",
        "decimal"
      ]
    },
    "scale": {
      "type": "integer",
      "minimum": 0,
      "maximum": 12
    },
    "signed": {
      "type": "boolean"
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "currencyPointer": {
      "type": "string",
      "format": "starts_with",
      "pattern": "^\\/.*"
    },
    "fixedRows": {
      "type": "boolean"
    },
    "messages": {
      "type": "object",
      "propertyNames": {
        "type": "string"
      },
      "additionalProperties": {
        "type": "string",
        "maxLength": 200
      }
    },
    "lookup": {
      "type": "object",
      "properties": {
        "source": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "valueColumn": {
          "type": "string",
          "minLength": 1
        },
        "filter": {
          "type": "object",
          "properties": {
            "column": {
              "type": "string",
              "minLength": 1
            },
            "fromPointer": {
              "type": "string",
              "format": "starts_with",
              "pattern": "^\\/.*"
            }
          },
          "required": [
            "column",
            "fromPointer"
          ],
          "additionalProperties": false
        },
        "allowFreeText": {
          "type": "boolean"
        }
      },
      "required": [
        "source",
        "valueColumn"
      ],
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

## ui:loomtiq (root)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "version": {
      "type": "number",
      "const": 1
    },
    "id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "sections": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "description": {
            "type": "string"
          },
          "columns": {
            "anyOf": [
              {
                "type": "number",
                "const": 1
              },
              {
                "type": "number",
                "const": 2
              },
              {
                "type": "number",
                "const": 3
              }
            ]
          },
          "collapsible": {
            "type": "boolean"
          },
          "fields": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "starts_with",
              "pattern": "^\\/.*"
            }
          },
          "notes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "after": {
                  "type": "string",
                  "format": "starts_with",
                  "pattern": "^\\/.*"
                },
                "text": {
                  "type": "string"
                }
              },
              "required": [
                "after",
                "text"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "id",
          "title",
          "columns",
          "fields"
        ],
        "additionalProperties": false
      }
    },
    "steps": {
      "type": "boolean"
    },
    "purpose": {
      "type": "string",
      "enum": [
        "edit",
        "submit"
      ]
    }
  },
  "required": [
    "version"
  ],
  "additionalProperties": false
}
```

## ui:loomtiq (field)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "widget": {
      "type": "string",
      "minLength": 1,
      "maxLength": 80
    },
    "display": {
      "type": "string",
      "minLength": 1,
      "maxLength": 40
    },
    "span": {
      "anyOf": [
        {
          "type": "number",
          "const": 1
        },
        {
          "type": "number",
          "const": 2
        },
        {
          "type": "number",
          "const": 3
        }
      ]
    },
    "visibleWhen": {
      "anyOf": [
        {
          "type": "object",
          "properties": {
            "pointer": {
              "type": "string",
              "format": "starts_with",
              "pattern": "^\\/.*"
            },
            "op": {
              "type": "string",
              "enum": [
                "eq",
                "ne",
                "in",
                "filled",
                "empty"
              ]
            },
            "value": {}
          },
          "required": [
            "pointer",
            "op"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "all": {
              "minItems": 1,
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "pointer": {
                    "type": "string",
                    "format": "starts_with",
                    "pattern": "^\\/.*"
                  },
                  "op": {
                    "type": "string",
                    "enum": [
                      "eq",
                      "ne",
                      "in",
                      "filled",
                      "empty"
                    ]
                  },
                  "value": {}
                },
                "required": [
                  "pointer",
                  "op"
                ],
                "additionalProperties": false
              }
            }
          },
          "required": [
            "all"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "any": {
              "minItems": 1,
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "pointer": {
                    "type": "string",
                    "format": "starts_with",
                    "pattern": "^\\/.*"
                  },
                  "op": {
                    "type": "string",
                    "enum": [
                      "eq",
                      "ne",
                      "in",
                      "filled",
                      "empty"
                    ]
                  },
                  "value": {}
                },
                "required": [
                  "pointer",
                  "op"
                ],
                "additionalProperties": false
              }
            }
          },
          "required": [
            "any"
          ],
          "additionalProperties": false
        }
      ]
    },
    "tagRules": {
      "maxItems": 30,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "match": {
            "type": [
              "string",
              "number",
              "boolean"
            ]
          },
          "tone": {
            "type": "string",
            "enum": [
              "indigo",
              "green",
              "red",
              "amber",
              "blue",
              "purple",
              "teal",
              "rose",
              "neutral"
            ]
          },
          "label": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          }
        },
        "required": [
          "match",
          "tone"
        ],
        "additionalProperties": false
      }
    },
    "tagFallback": {
      "anyOf": [
        {
          "type": "string",
          "enum": [
            "indigo",
            "green",
            "red",
            "amber",
            "blue",
            "purple",
            "teal",
            "rose",
            "neutral"
          ]
        },
        {
          "type": "string",
          "const": "auto"
        }
      ]
    },
    "currency": {
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "dateStyle": {
      "type": "string",
      "enum": [
        "medium",
        "iso",
        "dmy"
      ]
    },
    "thresholds": {
      "type": "object",
      "properties": {
        "low": {
          "type": "number"
        },
        "mid": {
          "type": "number"
        }
      },
      "required": [
        "low",
        "mid"
      ],
      "additionalProperties": false
    },
    "decimals": {
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "source": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "valueColumn": {
      "type": "string",
      "minLength": 1
    },
    "labelColumn": {
      "type": "string",
      "minLength": 1
    },
    "extraColumns": {
      "maxItems": 4,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1
      }
    },
    "pageSize": {
      "anyOf": [
        {
          "type": "number",
          "const": 10
        },
        {
          "type": "number",
          "const": 25
        },
        {
          "type": "number",
          "const": 50
        }
      ]
    },
    "filter": {
      "type": "object",
      "properties": {
        "column": {
          "type": "string",
          "minLength": 1
        },
        "fromPointer": {
          "type": "string",
          "format": "starts_with",
          "pattern": "^\\/.*"
        }
      },
      "required": [
        "column",
        "fromPointer"
      ],
      "additionalProperties": false
    },
    "allowFreeText": {
      "type": "boolean"
    },
    "grid": {
      "type": "object",
      "properties": {
        "columns": {
          "minItems": 1,
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "field": {
                "type": "string",
                "minLength": 1
              },
              "width": {
                "type": "integer",
                "minimum": 60,
                "maximum": 480
              },
              "display": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40
              },
              "label": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              }
            },
            "required": [
              "field"
            ],
            "additionalProperties": false
          }
        },
        "computed": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string",
                "minLength": 1
              },
              "label": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              },
              "op": {
                "type": "string",
                "const": "multiply"
              },
              "of": {
                "minItems": 2,
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1
                }
              },
              "display": {
                "type": "string",
                "minLength": 1,
                "maxLength": 40
              }
            },
            "required": [
              "id",
              "op",
              "of"
            ],
            "additionalProperties": false
          }
        },
        "totals": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "column": {
                "type": "string",
                "minLength": 1
              },
              "op": {
                "type": "string",
                "enum": [
                  "sum",
                  "count",
                  "min",
                  "max"
                ]
              },
              "label": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              }
            },
            "required": [
              "column",
              "op"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "columns"
      ],
      "additionalProperties": false
    },
    "lines": {
      "type": "object",
      "properties": {
        "rowKey": {
          "type": "string",
          "format": "starts_with",
          "pattern": "^\\/.*"
        },
        "rowVersion": {
          "type": "string",
          "format": "starts_with",
          "pattern": "^\\/.*"
        }
      },
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

## Grid Layout

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "schemaVersion": {
      "type": "number",
      "const": 1
    },
    "kind": {
      "type": "string",
      "const": "grid"
    },
    "id": {
      "type": "string",
      "minLength": 1
    },
    "rowKey": {
      "type": "string",
      "format": "starts_with",
      "pattern": "^\\/.*"
    },
    "columns": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "pointer": {
            "type": "string",
            "minLength": 1
          },
          "label": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "width": {
            "type": "integer",
            "minimum": 60,
            "maximum": 480
          },
          "pin": {
            "anyOf": [
              {
                "type": "null"
              },
              {
                "type": "string",
                "const": "left"
              }
            ]
          },
          "hidden": {
            "type": "boolean"
          },
          "align": {
            "type": "string",
            "enum": [
              "start",
              "end"
            ]
          },
          "sortable": {
            "type": "boolean"
          },
          "filterable": {
            "type": "boolean"
          },
          "display": {
            "type": "string",
            "minLength": 1,
            "maxLength": 40
          },
          "tagRules": {
            "maxItems": 30,
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "match": {
                  "type": [
                    "string",
                    "number",
                    "boolean"
                  ]
                },
                "tone": {
                  "type": "string",
                  "enum": [
                    "indigo",
                    "green",
                    "red",
                    "amber",
                    "blue",
                    "purple",
                    "teal",
                    "rose",
                    "neutral"
                  ]
                },
                "label": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 80
                }
              },
              "required": [
                "match",
                "tone"
              ],
              "additionalProperties": false
            }
          },
          "tagFallback": {
            "anyOf": [
              {
                "type": "string",
                "enum": [
                  "indigo",
                  "green",
                  "red",
                  "amber",
                  "blue",
                  "purple",
                  "teal",
                  "rose",
                  "neutral"
                ]
              },
              {
                "type": "string",
                "const": "auto"
              }
            ]
          },
          "currency": {
            "type": "string",
            "pattern": "^[A-Z]{3}$"
          },
          "dateStyle": {
            "type": "string",
            "enum": [
              "medium",
              "iso",
              "dmy"
            ]
          },
          "thresholds": {
            "type": "object",
            "properties": {
              "low": {
                "type": "number"
              },
              "mid": {
                "type": "number"
              }
            },
            "required": [
              "low",
              "mid"
            ],
            "additionalProperties": false
          },
          "decimals": {
            "type": "integer",
            "minimum": 0,
            "maximum": 9007199254740991
          },
          "labelColumn": {
            "type": "string",
            "minLength": 1
          }
        },
        "required": [
          "id",
          "pointer"
        ],
        "additionalProperties": false
      }
    },
    "defaultSort": {
      "maxItems": 3,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "pointer": {
            "type": "string",
            "minLength": 1
          },
          "dir": {
            "type": "string",
            "enum": [
              "asc",
              "desc"
            ]
          }
        },
        "required": [
          "pointer",
          "dir"
        ],
        "additionalProperties": false
      }
    },
    "pageSize": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "card": {
      "type": "object",
      "properties": {
        "title": {
          "type": "string",
          "minLength": 1
        },
        "subtitle": {
          "type": "string",
          "minLength": 1
        },
        "fields": {
          "maxItems": 6,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        }
      },
      "required": [
        "title",
        "fields"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "schemaVersion",
    "kind",
    "id",
    "columns"
  ],
  "additionalProperties": false
}
```

## Money and decimals

Money, quantities, rates and every other exact decimal are **decimal strings**, never JSON numbers. The Data Schema declares the field as a string with a canonical pattern, and `x-loomtiq` names the kind and the scale:

```json
{
  "type": "string",
  "title": "Unit price",
  "pattern": "^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$",
  "x-loomtiq": {
    "type": "money",
    "currency": "USD",
    "scale": 2
  }
}
```

- `type` is `money` or `decimal`. `scale` is the number of decimal places, from 0 to 12.
- `pattern` must be exactly `decimalPattern(scale)`: `^-?(0|[1-9][0-9]*)(\.[0-9]{1,2})?$` for scale 2, with no exponent, no grouping, no leading zeros and no `+`. `signed: false` drops the minus sign (`^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$`).
- A value with more decimal places than the scale is rejected, never rounded. A JSON number where a decimal string is required is rejected by the schema type.
- `type` may be `"string"` or `["string", "null"]`. A decimal field may not carry `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` or `multipleOf`, because those keywords do nothing on a string.
- `currency` (an ISO 4217 code in the currency table) or `currencyPointer` (a pointer to the field that holds the code) names the currency of a money field. For a fixed currency the scale equals the number of decimal places of that currency.
- Plain `number` and `integer` fields that hold neither money nor a quantity stay JSON numbers.
- Problem codes: `DECIMAL_TYPE`, `DECIMAL_PATTERN`, `DECIMAL_BOUNDS`, `DECIMAL_SCALE`, `UNKNOWN_CURRENCY`.

## Limits

- `maxPropertiesTotal`: 500
- `maxPropertiesPerObject`: 200
- `maxEnumValues`: 500
- `maxDepth`: 5
- `maxRecordDepth`: 32
- `maxSchemaBytes`: 262144
- `maxRecordBytes`: 2097152
- `maxArrayRows`: 1000
- `maxPatternLength`: 300
- `maxMessageLength`: 200
- `maxLabelLength`: 80
- `maxHelpLength`: 500
- `maxPlaceholderLength`: 120
- `validatorCacheSize`: 200
- `maxTagRules`: 30
- `maxExtraColumns`: 4
- `maxSourceIdLength`: 120
- `maxDecimalScale`: 12

## Profile

Tier C keywords are rejected for rendering and designing (`UNSUPPORTED_KEYWORD`) and do not block storage.

- tier C `oneOf`
- tier C `anyOf`
- tier C `not`
- tier C `patternProperties`
- tier C `additionalItems`
- tier C `contains`
- tier C `$defs`
- tier C `dependentRequired`
- tier C `dependentSchemas`
- tier C `unevaluatedProperties`
- tier C `unevaluatedItems`
- tier C `prefixItems`
- tier C `contentMediaType`
- tier C `contentEncoding`

- tier B `$id`
- tier B `$comment`
- tier B `id`
- tier B `writeOnly`
- tier B `deprecated`
- tier B `minProperties`
- tier B `maxProperties`

## rjsf 6.11.1 keys

- `ui:ArrayFieldDescriptionTemplate`
- `ui:ArrayFieldItemTemplate`
- `ui:ArrayFieldTemplate`
- `ui:ArrayFieldTitleTemplate`
- `ui:BaseInputTemplate`
- `ui:DescriptionFieldTemplate`
- `ui:ErrorListTemplate`
- `ui:FieldErrorTemplate`
- `ui:FieldHelpTemplate`
- `ui:FieldTemplate`
- `ui:ObjectFieldTemplate`
- `ui:TitleFieldTemplate`
- `ui:UnsupportedFieldTemplate`
- `ui:WrapIfAdditionalTemplate`
- `ui:accept`
- `ui:addable`
- `ui:allowClearTextInputs`
- `ui:autocapitalize`
- `ui:autocomplete`
- `ui:autofocus`
- `ui:classNames`
- `ui:copyable`
- `ui:definitions`
- `ui:deprecatedHandling`
- `ui:description`
- `ui:disabled`
- `ui:duplicateKeySuffixSeparator`
- `ui:emptyValue`
- `ui:enableMarkdownInDescription`
- `ui:enableMarkdownInHelp`
- `ui:enableOptionalDataFieldForType`
- `ui:enumDisabled`
- `ui:enumNames`
- `ui:enumOrder`
- `ui:field`
- `ui:fieldReplacesAnyOrOneOf`
- `ui:filePreview`
- `ui:format`
- `ui:globalOptions`
- `ui:help`
- `ui:hideError`
- `ui:inline`
- `ui:inputType`
- `ui:label`
- `ui:layoutGrid`
- `ui:optionValueFormat`
- `ui:options`
- `ui:optionsSchemaSelector`
- `ui:order`
- `ui:orderable`
- `ui:placeholder`
- `ui:readonly`
- `ui:removable`
- `ui:rootFieldId`
- `ui:rows`
- `ui:style`
- `ui:submitButtonOptions`
- `ui:title`
- `ui:widget`
- `ui:yearsRange`

## rjsf widgets

- boolean: checkbox, radio, select, hidden
- string: text, password, email, hostname, ipv4, ipv6, uri, data-url, radio, select, textarea, hidden, date, datetime, date-time, alt-date, alt-datetime, time, color, file
- number: text, select, updown, range, radio, hidden
- integer: text, select, updown, range, radio, hidden
- array: select, checkboxes, files, hidden

## Default messages

- `required`: Required
- `additionalProperties`: Not an allowed field
- `minLength`: Must be at least 1 characters
- `maxLength`: Must be at most 1 characters
- `pattern`: Does not match the expected form
- `format`: Enter a valid email address
- `minimum`: Must be at least 1
- `maximum`: Must be at most 1
- `exclusiveMinimum`: Must be greater than 1
- `exclusiveMaximum`: Must be less than 1
- `multipleOf`: Must be a multiple of 1
- `minItems`: Must have at least 1 items
- `maxItems`: Must have at most 1 items
- `uniqueItems`: Items must be unique
- `enum`: Must be one of the allowed values
- `const`: Must equal the required value
- `type`: Must be text
- `dependencies`: Also requires name

## Theme

Colour, radius, spacing and font come from antd tokens through `ConfigProvider`. No stylesheet defines these private variables:

- `--lmtq-bg`
- `--lmtq-surface`
- `--lmtq-surface-alt`
- `--lmtq-border`
- `--lmtq-text`
- `--lmtq-text-muted`
- `--lmtq-accent`
- `--lmtq-accent-text`
- `--lmtq-focus-ring`
- `--lmtq-danger`
- `--lmtq-warning`
- `--lmtq-success`
- `--lmtq-row-hover`
- `--lmtq-row-selected`
- `--lmtq-header-bg`
- `--lmtq-tone-indigo-bg`
- `--lmtq-tone-indigo-fg`
- `--lmtq-tone-green-bg`
- `--lmtq-tone-green-fg`
- `--lmtq-tone-red-bg`
- `--lmtq-tone-red-fg`
- `--lmtq-tone-amber-bg`
- `--lmtq-tone-amber-fg`
- `--lmtq-tone-blue-bg`
- `--lmtq-tone-blue-fg`
- `--lmtq-tone-purple-bg`
- `--lmtq-tone-purple-fg`
- `--lmtq-tone-teal-bg`
- `--lmtq-tone-teal-fg`
- `--lmtq-tone-rose-bg`
- `--lmtq-tone-rose-fg`
- `--lmtq-tone-neutral-bg`
- `--lmtq-tone-neutral-fg`
- `--lmtq-confidence-low`
- `--lmtq-confidence-mid`
- `--lmtq-confidence-high`
- `--lmtq-radius`
- `--lmtq-space-1`
- `--lmtq-space-2`
- `--lmtq-space-3`
- `--lmtq-space-4`
- `--lmtq-font`
- `--lmtq-font-mono`
- `--lmtq-font-size-sm`
- `--lmtq-font-size-md`
- `--lmtq-row-height`
