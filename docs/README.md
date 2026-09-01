# docs

This folder contains the documentation on how to implement each route/flow.

## Routes

For each route follow this format:

```md
---

## `<route>`

### Purpose
one line purpose.

### What the route does
1. Validates request.
2. Verifies if something exists.
3. Takes action.
4. Returns something.

### How it does it

#### Request body schema
| Field       | Type     | Required | Notes       |
|:------------|:---------|:---------|:------------|
| `something` | `type[]` | Yes/No   | Short note. |

#### Database objects touched
**`users` table**
- Query by `name` = `something`

**`other` join table**
- Insert one row per user id

#### Data transformations
- `something` is normalized by lowercasing and other operations.

#### Response contract
- `200 OK` - `{return: type[]}` - when
- `422 Unprocessable Entity` - zod validation error.

---
```

Don't add any other headings.
Mention any response-related rules in the response contract and other general rules in the data transformation.
Don't need to mention the files in which the db schemas are located.
Don't repeat the whole schema either.

Some things to keep in mind for implementing the routes:

- Validation is already completed before the code will reach the handler you will write. You do not/should not validate manually. This includes sending 422 errors.
