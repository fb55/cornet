import type { Random } from "./random.ts";

type Names = readonly [string, ...string[]];

const ATTRIBUTES = [
    "x",
    "x=1",
    "x=2",
    "X=1",
    'y="a b"',
    "y=a-b",
    "y=B",
    "class=k",
    'class="K m"',
    "id=i",
    "lang=de",
    "lang=en-US",
    'lang=""',
    "xml:lang=de-CH",
    "disabled",
    "checked",
    "selected",
    "multiple",
    "required",
    "readonly",
    "href=#",
    "type=checkbox",
    "type=radio",
    "type=text",
    "type=submit",
    "type=button",
] as const;

const TEXTS = [
    "a",
    "b",
    "ab",
    " ",
    "\n",
    "ba",
    "a b",
    "Σ",
    "aΣ",
    "A",
    "&amp;",
] as const;

/** Sets of names that belong together, so that selectors find something. */
const VOCABULARIES: readonly [Names, ...Names[]] = [
    ["a", "b", "c"],
    ["a", "b", "c"],
    ["select", "option", "hr"],
    ["i", "b", "p", "div"],
    ["div", "p", "template", "br"],
    ["ul", "li", "p", "b"],
    ["table", "tr", "td", "b", "tbody"],
    ["select", "option", "hr"],
    ["select", "option", "optgroup", "p"],
    ["form", "input", "button", "fieldset", "legend"],
    ["svg", "title", "p", "a", "foreignObject"],
    ["html", "body", "p", "head", "title"],
    ["h1", "a", "P", "textarea", "script"],
];

function words(list: string): Names {
    const [first = "", ...others] = list.split(" ");
    return [first, ...others];
}

/** The names of HTML, SVG and MathML that parsers or css-select know. */
const NAMES = words(
    "a address annotation-xml applet area article aside b base big body br button caption center code col colgroup dd desc details dialog div dl dt em embed fieldset font footer foreignObject form frame frameset h1 h2 head header hr html i iframe image img input keygen legend li link listing main malignmark marquee math menu meta mglyph mi mo mtext nobr noembed noframes noscript object ol optgroup option p param plaintext pre rb rp rt rtc ruby s script search section select small source span strike strong style summary svg table tbody td template textarea tfoot th thead title tr track tt u ul wbr x-y xmp",
);

/** The same for parse5, which treats most of these in a special way. */
const HTML_VOCABULARIES: readonly [Names, ...Names[]] = [
    ["b", "p", "i", "div", "a"],
    ["a", "div", "span", "b", "ul", "li"],
    ["b", "span", "p", "i", "em", "div"],
    ["b", "i", "em", "div"],
    ["a", "b", "em", "i", "u", "div"],
    ["b", "i", "span", "div", "table"],
    ["table", "tr", "td", "b", "tbody", "p"],
    ["table", "a", "div", "td", "i"],
    ["table", "caption", "col", "colgroup", "b", "th"],
    ["form", "div", "b", "table", "input", "p"],
    ["svg", "foreignObject", "p", "b", "title", "desc"],
    ["math", "mi", "b", "p", "annotation-xml", "mglyph"],
    ["html", "body", "p", "head", "title"],
    ["frameset", "p", "html", "b", "frame", "noframes"],
    ["head", "script", "body", "br", "style", "p"],
    ["template", "table", "b", "p", "td"],
    ["select", "option", "optgroup", "b", "table", "hr"],
    ["button", "p", "b", "nobr", "h1"],
    ["object", "marquee", "b", "p", "applet"],
    ["dl", "dt", "dd", "b", "ruby", "rt"],
    ["body", "a", "b", "p", "table", "form"],
];

/**
 * @param random - Where the choices come from.
 * @param isHtml - Whether parse5 will read the document.
 * @returns Some tag names.
 */
export function pickNames(random: Random, isHtml = false): Names {
    if (random.chance(50)) {
        return random.pick(isHtml ? HTML_VOCABULARIES : VOCABULARIES);
    }
    return [random.pick(NAMES), ...NAMES.filter(() => random.chance(4))];
}

function openTag(random: Random, name: string): string {
    let tag = `<${name}`;
    if (name === "option" && random.chance(20)) tag += " selected";
    while (random.chance(28)) tag += ` ${random.pick(ATTRIBUTES)}`;
    return `${tag}${random.chance(4) ? "/" : ""}>`;
}

/**
 * @param random - Where the choices come from.
 * @param names - The tag names to use.
 * @param size - The number of parts.
 * @returns Markup, with some tags that aren't closed or closed too early.
 */
export function makeDocument(
    random: Random,
    names: Names,
    size: number,
): string {
    // How often the innermost element isn't the one that is closed.
    const misnested = random.pick([0, 10, 50]);
    const opening = random.pick([45, 45, 62]);
    const open: string[] = [];
    let markup = "";
    for (let part = 0; part < size; part++) {
        const kind = random.below(100);
        if (kind < opening) {
            const name = random.pick(names);
            markup += openTag(random, name);
            open.push(name);
        } else if (kind < 75) {
            const from = random.chance(misnested)
                ? random.below(open.length)
                : -1;
            const [name] = open.splice(from, 1);
            if (name !== undefined) markup += `</${name}>`;
        } else if (kind < 80) {
            markup += `</${random.pick(names)}>`;
        } else if (kind < 96) {
            markup += random.pick(TEXTS);
        } else {
            markup += random.pick([
                "<!--a-->",
                "<![CDATA[a]]>",
                "<!doctype html>",
                "<?a b?>",
            ]);
        }
    }
    while (open.length > 0 && random.chance(80)) {
        markup += `</${open.pop() ?? ""}>`;
    }
    return markup;
}

/**
 * @param random - Where the choices come from.
 * @param markup - A document.
 * @returns The same in pieces.
 */
export function cut(random: Random, markup: string): string[] {
    const every = random.pick([1, 3, 10, 1000]);
    const chunks: string[] = [];
    let start = 0;
    while (start < markup.length) {
        const end = start + 1 + random.below(every * 2);
        chunks.push(markup.slice(start, end));
        start = end;
    }
    return chunks;
}
