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

`select()` takes a page as a stream and yields the elements that match, each as
soon as it is complete. When you leave the loop, the stream is closed, which stops
the download.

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

Returns a promise for the element that is complete first, or `null` if none
matches, and closes the source.

### `new Cornet(options)`

The handler. The options are those of domhandler (`withStartIndices`,
`withEndIndices` and `xmlMode`) and of css-select (`pseudos`, `quirksMode`,
`lowerCaseTags` and `lowerCaseAttributeNames`). Pass the same object to the
parser: `new Parser(new Cornet(options), options)`.

### `cornet.select(selector, callback, options)`

Calls `callback` with every element that matches `selector`. `selector` can
also be a function that receives an element and returns whether it matches.

An element is reported when it closes, so inner elements come before outer ones.
That is at its closing tag or, without one, where the parser ends it: a `<li>` at
the next `<li>`, for example. The callback may change or remove it.

What follows an element isn't known at that time, so selectors that depend on it,
such as `:last-child`, don't work as expected.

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
- With `xmlMode`, the names in a selector are case-sensitive.

## License

[BSD-2-Clause](LICENSE)
