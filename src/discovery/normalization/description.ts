import { convert } from "html-to-text";
import type { DescriptionResult } from "./types.js";

const BASIC_ENTITY_MAP: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

const BASIC_ENTITY_REGEX =
  /&(?:lt|gt|amp|quot|apos|nbsp|#39|#x27);/gi;

const ENCODED_HTML_TAG_REGEX = /&lt;\/?[a-z][a-z0-9]*(?:\s[^&]*)?&gt;/i;
const RAW_HTML_TAG_REGEX = /<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/i;

function decodeEntitiesOnce(input: string): string {
  return input.replace(BASIC_ENTITY_REGEX, (match) => {
    const replacement = BASIC_ENTITY_MAP[match.toLowerCase()];
    return replacement ?? match;
  });
}

function normalizeWhitespace(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const cleanedLines: string[] = [];
  let blankRun = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/[ \t\u00a0]+/g, " ").trim();
    if (line.length === 0) {
      blankRun += 1;
      if (blankRun <= 1 && cleanedLines.length > 0) {
        cleanedLines.push("");
      }
    } else {
      blankRun = 0;
      cleanedLines.push(line);
    }
  }

  while (
    cleanedLines.length > 0 &&
    cleanedLines[cleanedLines.length - 1] === ""
  ) {
    cleanedLines.pop();
  }

  return cleanedLines.join("\n");
}

function extractSections(cleanText: string): string[] {
  const sections: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of cleanText.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0) continue;

    // Japanese section markers (■, ▼, ◆, 【...】) or short colon/title headings
    if (/^[■▼◆●【]/.test(line) && line.length <= 80) {
      if (!seen.has(line)) {
        seen.add(line);
        sections.push(line);
      }
      continue;
    }

    if (
      line.length <= 60 &&
      /:$/.test(line) &&
      !/^https?:\/\//i.test(line) &&
      !line.startsWith("-") &&
      !line.startsWith("*")
    ) {
      const heading = line.slice(0, -1).trim();
      if (heading.length >= 2 && !seen.has(heading)) {
        seen.add(heading);
        sections.push(heading);
      }
    }
  }

  return sections;
}

export function extractCleanDescription(
  descriptionHtml: string | null,
): DescriptionResult {
  if (descriptionHtml === null || descriptionHtml.trim().length === 0) {
    return {
      cleanDescription: "",
      detectedSections: [],
      warnings: ["empty_description"],
      length: 0,
    };
  }

  const warnings: string[] = [];
  let htmlInput = descriptionHtml;

  // Greenhouse frequently wraps entity-encoded HTML (&lt;p&gt;...&lt;/p&gt;).
  // Perform at most one bounded decoding pass when encoded tags are present.
  if (
    !RAW_HTML_TAG_REGEX.test(htmlInput) &&
    ENCODED_HTML_TAG_REGEX.test(htmlInput)
  ) {
    htmlInput = decodeEntitiesOnce(htmlInput);
    warnings.push("entity_encoded_html_decoded");
  }

  if (/<(?:script|style|iframe|noscript)\b/i.test(htmlInput)) {
    warnings.push("non_content_markup_removed");
  }

  let extracted: string;
  if (RAW_HTML_TAG_REGEX.test(htmlInput)) {
    extracted = convert(htmlInput, {
      wordwrap: false,
      preserveNewlines: false,
      selectors: [
        { selector: "script", format: "skip" },
        { selector: "style", format: "skip" },
        { selector: "noscript", format: "skip" },
        { selector: "iframe", format: "skip" },
        { selector: "img", format: "skip" },
        { selector: "a", options: { ignoreHref: true } },
        {
          selector: "h1",
          options: { uppercase: false },
          format: "heading",
        },
        {
          selector: "h2",
          options: { uppercase: false },
          format: "heading",
        },
        {
          selector: "h3",
          options: { uppercase: false },
          format: "heading",
        },
        {
          selector: "h4",
          options: { uppercase: false },
          format: "heading",
        },
        {
          selector: "ul",
          options: { itemPrefix: "- " },
        },
      ],
    });
  } else {
    // Plain text input: decode entities once if present, preserving <, >, <=, >=, C++, etc.
    extracted = decodeEntitiesOnce(htmlInput);
  }

  const cleanDescription = normalizeWhitespace(extracted);
  if (cleanDescription.length === 0) {
    warnings.push("empty_after_cleaning");
  }

  const detectedSections = extractSections(cleanDescription);

  return {
    cleanDescription,
    detectedSections,
    warnings,
    length: cleanDescription.length,
  };
}
