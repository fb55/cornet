# cornet [![Node.js CI](https://github.com/fb55/node-cornet/actions/workflows/nodejs-test.yml/badge.svg)](https://github.com/fb55/node-cornet/actions/workflows/nodejs-test.yml)

Find and change elements of an HTML or XML page with CSS selectors, while the
page is still being parsed.

cornet is a handler for [htmlparser2](https://github.com/fb55/htmlparser2). It
builds the document like
[domhandler](https://github.com/fb55/domhandler) does, and calls you with every
element that matches a selector, as soon as the element is complete. You can
read a few elements without waiting for the rest of the page, or change
elements before the page is finished. Selectors are those of
[css-select](https://github.com/fb55/css-select).

> The **cornet** is a brass instrument very similar to the trumpet, distinguished
> by its conical bore, compact shape, and mellower tone quality. -
> [Wikipedia](https://en.wikipedia.org/wiki/Cornet)

(It started as a small replacement for
[trumpet](https://github.com/substack/node-trumpet).)

## Install

    npm install cornet htmlparser2

The examples also use domutils and dom-serializer, which you install the same way.

## Example

```js
import { Cornet } from "cornet";
import { textContent } from "domutils";
import { Parser } from "htmlparser2";

const cornet = new Cornet();

cornet.remove("script");
cornet.select("li > a[href]", (link) => {
    console.log(textContent(link), link.attribs.href);
});

const parser = new Parser(cornet);
parser.write('<ul><li><a href="/one">One</a></li>'); //=> One /one
parser.write('<li><a href="/two">Two</a></li></ul>'); //=> Two /two
parser.end();
```

To parse a stream, pass the handler to htmlparser2's `WritableStream` or
`WebWritableStream` instead.

Once parsing has ended, `cornet.root` is the document with all changes.
[dom-serializer](https://github.com/cheeriojs/dom-serializer) turns it into
markup again:

```js
import { Cornet } from "cornet";
import render from "dom-serializer";
import { Parser } from "htmlparser2";

const cornet = new Cornet();

cornet.select("img", (image) => {
    image.attribs.loading = "lazy";
});
cornet.remove("[onclick]");

new Parser(cornet).end(
    "<p><img src=a.png><button onclick=x()>Buy</button></p>",
);

console.log(render(cornet.root)); //=> <p><img src="a.png" loading="lazy"></p>
```

## API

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
