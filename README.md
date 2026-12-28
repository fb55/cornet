# cornet [![Node.js CI](https://github.com/fb55/node-cornet/actions/workflows/nodejs-test.yml/badge.svg)](https://github.com/fb55/node-cornet/actions/workflows/nodejs-test.yml)

Find and change elements of an HTML or XML page with CSS selectors, while the
page is still being parsed.

Read a few elements without downloading the rest of the page, or change elements
before the page is finished. The page is parsed by
[htmlparser2](https://github.com/fb55/htmlparser2), elements are those of
[domhandler](https://github.com/fb55/domhandler), and selectors are those of
[css-select](https://github.com/fb55/css-select).

> The **cornet** is a brass instrument very similar to the trumpet, distinguished
> by its conical bore, compact shape, and mellower tone quality. -
> [Wikipedia](https://en.wikipedia.org/wiki/Cornet)

(It started as a small replacement for
[trumpet](https://github.com/substack/node-trumpet).)

## Install

    npm install cornet

The examples also use domutils, dom-serializer, encoding-sniffer and
htmlparser2, which you install the same way.

## Read elements

`select()` takes a page as a stream and yields the elements that match, usually
[at their closing tag](#when-an-element-is-reported). When you leave the loop, the
stream is closed, which stops the download.

```js
import { select } from "cornet";
import { textContent } from "domutils";

const { body } = await fetch("https://example.com/news", {
    signal: AbortSignal.timeout(10_000),
});

let count = 0;

for await (const link of select(body ?? [], "article h2 > a[href]")) {
    console.log(textContent(link), link.attribs.href);
    if (++count === 2) break; // Two are enough: stop the download.
}
//=> First story /1
//=> Second story /2
```

The bytes of a stream are read as UTF-8. For pages in other encodings, decode
them first, for example with the `DecodeStream` of
[encoding-sniffer](https://github.com/fb55/encoding-sniffer), which finds out the
encoding like browsers do:

```js
import { pipeline } from "node:stream";

import { selectOne } from "cornet";
import { textContent } from "domutils";
import { DecodeStream } from "encoding-sniffer";

const { body, headers } = await fetch("https://example.com/japanese");
const type = headers.get("content-type");
const [, charset] = /charset="?([^";]+)/i.exec(type) ?? [];
const decoder = new DecodeStream({ transportLayerEncodingLabel: charset });
const page = pipeline(body ?? [], decoder, () => {}); // `selectOne()` reports errors.

const title = await selectOne(page, "title");
if (title) console.log(textContent(title)); //=> 日本
```

## Change elements

A `Cornet` is a handler for htmlparser2. It builds the document and calls you
with the elements that match. Once parsing has ended, `cornet.root` is the
document with all changes, which
[dom-serializer](https://github.com/cheeriojs/dom-serializer) turns into markup
again.

```js
import { Cornet } from "cornet";
import render from "dom-serializer";
import { Parser } from "htmlparser2";

const cornet = new Cornet();

cornet.select("img", (image) => {
    image.attribs.loading = "lazy";
});
cornet.remove("[onclick]");

const parser = new Parser(cornet);
parser.write("<p><img src=a.png>");
parser.write("<button onclick=x()>Buy</button>");
parser.end("</p>");

console.log(render(cornet.root)); //=> <p><img src="a.png" loading="lazy"></p>
```

To parse a stream, pass the handler to htmlparser2's `WritableStream` or
`WebWritableStream` instead of its `Parser`.

## Parse like browsers do

htmlparser2 is fast and takes markup as it is written. Browsers repair it: they
add a `<tbody>` to a table, move a stray paragraph out of it, and close elements
in the right order. If your selectors come from a browser, or pages are badly
broken, use the `Cornet` of `cornet/parse5`, which parses with
[parse5](https://github.com/inikulin/parse5):

    npm install cornet parse5 parse5-htmlparser2-tree-adapter

There is no separate parser here; you write the page to the `Cornet`:

```js
import { Cornet } from "cornet/parse5";
import render from "dom-serializer";

const cornet = new Cornet();
cornet.select("tbody > tr > td", (cell) => console.log(cell.attribs.id));
cornet.remove("table p");

cornet.write("<table><td id=a>1");
cornet.end("<p>2</table>");

console.log(render(cornet.root));
//=> a
//=> <html><head></head><body><table><tbody><tr><td id="a">1</td></tr></tbody></table></body></html>
```

## API

### `select(source, selector, options)`

Returns an async iterator over the elements of `source` that match `selector`.

- `source` is a string, a `Uint8Array`, or anything that yields these: a Node.js
  or web stream, the body of a response, a generator. It is read as you take the
  elements. When you leave the loop, the `return()` of its iterator is called, if
  there is one; the streams of Node.js and the web are closed by that.
- `selector` is a selector, or a function that receives an element and returns
  whether it matches.
- `options` are those of [htmlparser2](https://github.com/fb55/htmlparser2) and
  `Cornet`.

To stop on a signal, pass the signal to what loads the page.

### `selectOne(source, selector, options)`

Returns a promise for the first element that `select()` would yield, or `null` if
none matches, and closes the source. That is not always the first one in the
document: an inner element comes before the one around it.

### `new Cornet(options)`

The handler. The options are those of domhandler (`withStartIndices`,
`withEndIndices` and `xmlMode`) and of css-select (`pseudos`, `quirksMode`,
`lowerCaseTags` and `lowerCaseAttributeNames`). Pass the same object to the
parser: `new Parser(new Cornet(options), options)`.

### `cornet.select(selector, callback, options)`

Calls `callback` with every element that matches `selector`. `selector` can
also be a function that receives an element and returns whether it matches.

The callback may change the element, remove it, or put something in its place.

Returns a function that stops the selector. There are two more ways to stop:

- `once: true` stops after the first match.
- `signal` stops when an
  [`AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal)
  is aborted.

```js
import { Cornet } from "cornet";
import { textContent } from "domutils";
import { Parser } from "htmlparser2";

const cornet = new Cornet();

cornet.select("title", (title) => console.log(textContent(title)), {
    once: true,
});

new Parser(cornet).end(
    "<title>A page</title><svg><title>An image</title></svg>",
);
//=> A page
```

### `cornet.remove(selector, options)`

Removes every element that matches `selector` from the document. Takes the same
options and also returns a function that stops it.

### `cornet/parse5`

`new Cornet(options)` takes the options of
[parse5](https://parse5.js.org/interfaces/parse5.ParserOptions.html) (except
`treeAdapter`) and those of css-select. It has `root`, `select()` and `remove()`,
as above, and:

- `cornet.write(chunk)` parses the next part of the page, a string, and then
  reports the elements that are certain.
- `cornet.end(chunk)` parses the last part, if any, and ends the page.

## When an element is reported

cornet reports the same elements that css-select finds in the finished document
(with `cacheResults: false`), as long as callbacks don't change the page and the
selector is there from the start to the end. It never reports an element twice for
one call of `select()`, also if a callback moves it. When it reports one depends on
the selector:

| Selector                                                                                 | Reported                          |
| ---------------------------------------------------------------------------------------- | --------------------------------- |
| `ul > li.new`, `h2 + p`, `li:nth-child(2n)`, `li:first-child a`, `li:has(img)`, `:empty` | at the closing tag of the element |
| `li:last-child`, `li:not(:last-child)`, `h2:has(+ p)`, `ul:has(img) > li`, `:checked`    | at the closing tag of its parent  |
| `tr:last-child > td`                                                                     | at that of its grandparent        |
| `li:last-child a`, `article:has(img) h2`                                                 | when the `li`, `article` would be |
| `article:has(img) h2 > a`, `li:nth-child(2 of .new)`, `:lang()`, functions in `pseudos`  | at the end of the document        |

If the page leaves out a closing tag, the place where the parser ends the element
counts: for a `<li>`, that can be the next `<li>`.

So something that follows an element, or is inside of an ancestor, makes it wait:
the `a` in `li:last-child a` comes at the end of the list. That only works for one
element after a space, others wait for the end. So do lists with such a part. Any
list waits for the part that is settled last: with `li:last-child, li.new`, both
wait for the parent. Use two calls of `select()` to get each as early as possible.
Replacing a pseudo-class of css-select with `pseudos` can make others wait for the
end, too. If the parser never gets to the end, elements that are still waiting are
not reported.

Elements come in the order of these closing tags; those in one ancestor, and at the
end, in the order of the document. If one tag settles several, the first `select()`
call goes first.

**What callbacks change.** Selectors still see an element where it was parsed
after a callback has removed, replaced or wrapped it: `script + p` matches after
you removed the script, and `cornet.remove("li:first-child")` removes one item
of a list. Changes to attributes, names and text count for what is tested later:
after `delete image.attribs.src`, `p:has(img[src])` no longer matches. With
`div:has(img) p.new`, a class that a `<p>` gets after its parent was closed may
come too late. Whether selectors see other elements that a callback adds or
removes depends on what the other callbacks received, so don't rely on it.

**Functions** in place of a selector are asked at the closing tag, and see the
document as callbacks have left it.

**Later calls.** A selector that is added while the page is being parsed, also by
a callback, starts with the next element that is closed. It may miss what callbacks
have removed before.

**Templates**: as in css-select, elements inside of a `<template>` are not
reported, unless `xmlMode` is set.

**With `cornet/parse5`**, callbacks run after each `write()`, when all of that part
is in the document. Some elements wait longer, as parse5 can still move them:

- Inside of a `<b>`, `<a>` or another formatting element, with an element such as
  `<div>` between them, until that is closed: in `<a><div><p>`, the `<p>` waits for
  the `</div>`. If the markup is misnested there, some wait for the end.
- Until the `<body>` has text or an element such as `<img>`, `<li>` or `<table>`,
  unless there is a `<body>` tag.
- Until an ancestor is closed, if a selector asks for the place of one that can be
  a table, or for a missing attribute of one that can be the `<body>`:
  `:first-child td` and `:not(.dark) p`, but not `tr:first-child td` or
  `div:not(.dark) p`. `:header a` waits for the heading, too.

While more than 64 elements are open, cornet doesn't look for matches after every
small part. Matches can then wait for a later part or for the final scan. That
scan uses document order, which can change which match a `once` selector gets.

If parse5 replaces a wrongly nested formatting element by a copy, a selector that
is added later can also get the old one.

**Memory.** With htmlparser2, removing links with `cornet.remove("a")` alone lets
them be collected. Some selectors, including `li:last-child` and `[rel~=nofollow]`,
make cornet save the children of all ancestors of each element that it reports
from then on. Those children stay reachable for as long as their parent, even if
the selector is stopped. `cornet/parse5` always saves these children.

This is checked with random selectors and documents: `npm run fuzz` compares
cornet with css-select (with `cacheResults: false`) for a minute, and
`npm run fuzz -- 60 1 parse5` does it with parse5.

## Changes from 0.1

- `Cornet` is a named export: `import { Cornet } from "cornet"`. CommonJS callers
  can use `require("cornet").Cornet` on Node.js 20.x from 20.19, or on Node.js
  22.12 and later.
- cornet is no longer an `EventEmitter`. Instead of listening for `element`, use
  `cornet.select("*", callback)`. Instead of listening for `dom`, read
  `cornet.root` once the parser has ended.
- Instead of `cornet.removeListener("element", listener)`, call the function that
  `select()` returned.
- Elements are those of domhandler 6, so current versions of domutils and
  dom-serializer work with them.
- Selectors that depend on what follows an element, such as `:last-child`,
  `:not(:last-child)` or `:has(+ p)`, used to be tested too early. Now they
  [wait until they are certain](#when-an-element-is-reported).
- Selectors find elements where they were parsed, also after a callback has
  removed them.
- Elements inside of a `<template>` are not reported.
- With `xmlMode`, the names in a selector are case-sensitive.

## License

[BSD-2-Clause](LICENSE)
