---
myst:
  html_meta:
    "description": "The rules by which plone-glossary finds glossary terms in a text, each with an example."
    "property=og:description": "The rules by which plone-glossary finds glossary terms in a text, each with an example."
    "property=og:title": "Matching rules"
    "keywords": "Plone, Volto, glossary, matching, terms, case"
---

# Matching rules

This page lists the rules by which the package finds glossary terms in a text.
Each rule has an example.
In the examples, square brackets mark the text that the package finds as a term.

The package applies these rules to each text that `GlossaryText` receives as a string.
In a Slate text, that is each text run.
The terms come from the endpoint `@tooltip_terms` of `collective.glossary`, in the order the backend sends them.

(matching-rules-list)=

## The nine rules

(matching-rules-whole-words)=

### 1. Whole words only

A match must not border on a letter, a combining mark, or a number character such as a digit or `²`.
Punctuation, symbols, spaces, and hyphens are word boundaries.

| Term | Text | Result |
| --- | --- | --- |
| `Klima` | `Klimawandel` | `Klimawandel` |
| `CO` | `CO2 steigt` | `CO2 steigt` |
| `Klima` | `(Klima), Klima-Wandel` | `([Klima]), [Klima]-Wandel` |
| `Klima` | `des Klimas` | `des Klimas` |
| `Klima` with the variant `Klimas` | `des Klimas` | `des [Klimas]` |
| `Klima` | `info@klima.at` | `info@[klima].at` |

A term also matches inside an email address or a web address that a text holds as plain text.
The characters around it, such as `@`, `.`, and `/`, are word boundaries.

An inflected form, such as a plural or a genitive, is another word.
It matches only when the glossary lists it as a variant of the term.
The endpoint `@tooltip_terms` sends every title and every variant as an entry of its own.
Each entry has the definitions of its term.

(matching-rules-longest)=

### 2. Left to right, the longest term first

The package reads the text from left to right.
At the same position, the longest term wins.
Matches never overlap.

| Terms | Text | Result |
| --- | --- | --- |
| `Climate`, `Climate Change` | `Climate Change is real` | `[Climate Change] is real` |
| `Change Agent`, `Climate Change` | `Climate Change Agent` | `[Climate Change] Agent` |

(matching-rules-case)=

### 3. Case

By default, terms match regardless of case.
A term that has uppercase letters and no lowercase letter, such as `REST` or `CO2`, always matches its exact spelling.
With the setting `caseSensitive`, every term matches only its exact spelling.

| Term | Setting | Text | Result |
| --- | --- | --- | --- |
| `Hello` | default | `hello HELLO hElLo` | `[hello] [HELLO] [hElLo]` |
| `REST` | default | `REST rest Rest` | `[REST] rest Rest` |
| `Hello` | `caseSensitive: true` | `Hello hello` | `[Hello] hello` |

(matching-rules-exact-spelling)=

### 4. Exact spelling before backend order

When two terms differ only in case, a match belongs to the term with exactly the matched spelling.
Without such a term, the match belongs to the first of them in the backend's order.
The popover shows the definitions of the term the match belongs to.

| Terms in backend order | Text | Terms of the matches |
| --- | --- | --- |
| `Wetter`, `wetter` | `WETTER wetter Wetter` | `Wetter`, `wetter`, `Wetter` |

(matching-rules-whitespace)=

### 5. Any whitespace matches any whitespace

In a term of several words, any run of whitespace matches any run of whitespace in the text.
This includes non-breaking spaces and line breaks, `\n` or `\r\n`.
A match across a line break keeps the break on the page, see {ref}`components-occurrence`.

| Term | Text | Result |
| --- | --- | --- |
| `Climate Change` | `Climate` and `Change` separated by a non-breaking space | one match |
| `Climate Change` | `Climate`, a line break, two spaces, and `Change` | one match |

(matching-rules-literal)=

### 6. Special characters are literal

A term matches as written.
Characters that have a meaning in regular expressions have none in a term.

| Terms | Text | Result |
| --- | --- | --- |
| `C++`, `f(x)`, `a.b` | `C++ und f(x) und axb und a.b` | `[C++] und [f(x)] und axb und [a.b]` |

(matching-rules-dropped)=

### 7. Empty terms, long terms, and terms without a definition are dropped

The package drops a term that is empty or holds only whitespace.
It drops a term that is longer than 100 characters.
It drops definitions that are empty, blank, or not a string, and a term that has no definition left.
Entries with the same spelling become one term with the definitions of all of them, in the backend's order.

| Term | Definitions | Text | Result |
| --- | --- | --- | --- |
| `Leer` | none | `Leer` | `Leer` |
| `Klima` twice | `<p>1</p>` and `<p>2</p>` | `Klima` | `[Klima]` with both definitions |
| a term of 100 characters | `<p>d</p>` | the same 100 characters | one match |
| a term of 101 characters | `<p>d</p>` | the same 101 characters | no match |

The limit applies to each title and to each variant on its own.
A dropped variant does not affect the title of its term.
The glossary view and the term view show a long term like any other.

The package counts the Unicode code points of a term in the form in which it compares terms with texts, see {ref}`matching-rules-equivalent`.
In that form, each run of whitespace counts as one character.
Whitespace at the start and at the end does not count, and neither do soft hyphens.
A letter with an accent counts once when Unicode has a composed form for it, such as `é`.
Otherwise, the letter and each of its combining marks count as one character each.
An emoji such as 😀 counts once.
An emoji that joins several emoji, such as 👩‍🔬, counts each emoji and each joiner.

(matching-rules-never-throws)=

### 8. The matcher never throws

A term that the package cannot use is left out, see {ref}`matching-rules-dropped`.
The other terms still match.
When no search can be built from the remaining terms, the text stays plain.
This happens in a browser without lookbehind in regular expressions, see {ref}`limits-lookbehind`.
It also happens when the terms together are too large for the JavaScript engine.
V8, the engine of Chrome, Edge, and Node.js, rejects the search over enough long terms that begin alike.
Other engines may build such a search.
Matching with it then takes long, see {ref}`limits-size`.

| Terms | Text | Result |
| --- | --- | --- |
| terms that together are too large for the JavaScript engine, and `ok` | `Das ok` | `Das ok` |

(matching-rules-one-search)=

### 9. One search per case rule

The package does not search the text once per term.
It builds at most one search expression per case rule.
One expression holds the terms that match their exact spelling, the other holds all other terms.
It builds them once per list of terms, before it searches any text.

| Terms | Setting | Search expressions |
| --- | --- | --- |
| `Klima`, `klima`, `REST` | default | two: one for `Klima` and `klima`, one for `REST` |

(matching-rules-equivalent)=

## Spellings that count as the same

The package compares terms and texts in a common form.
The following differences in spelling do not keep a term from matching.
The page always shows the text as it was written.

| Difference | Term | Text | Result |
| --- | --- | --- | --- |
| Composed and decomposed characters | `Ökosystem` | `Ökosystem` written as `O` and a combining diaeresis | one match |
| Soft hyphens, U+00AD | `Klima` | `Kli` and `ma` with a soft hyphen between them | one match |
| Hyphen-minus, hyphen U+2010, and non-breaking hyphen U+2011 | `Klima-Wandel` | `Klima-Wandel` written with a non-breaking hyphen | one match |

A term given in both composed and decomposed form is one term.
A soft hyphen is not a word boundary.
`Klima` does not match in `Klimawandel` written with a soft hyphen after `Klima`.
A non-breaking hyphen is a word boundary, like a hyphen.

(matching-rules-limits)=

## Limits

The limits of matching are text split by formatting, scripts written without spaces, case folding, and Korean text in conjoining jamo.
{ref}`limits-design` describes them.
{ref}`limits-lookbehind` describes browsers without lookbehind in regular expressions.
{ref}`limits-size` describes the size of a glossary that the package supports.
