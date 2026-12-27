---
name: seo-geo
title: SEO and GEO
description: Search visibility for a website, in classic search (SEO) and in AI answers (GEO). Use for metadata, structured data, sitemaps, page copy structure and pre-launch search checks.
---
# SEO and GEO

GEO rests on the same base as SEO: pages that load, can be read without running scripts, and answer a real question. Do the base first.

## Technical base
- Main content is in the HTML the server sends. Check with `curl`, not only in the browser.
- One canonical address per page. Right status codes. No accidental `noindex`. Sitemap lists only real, indexable pages.
- Unique title and description per page. One `h1`. Headings in order. Real links with meaningful text.
- Arabic and English versions: `lang`, `dir`, and `hreflang` pointing both ways, with an address for each language.
- Fast and stable: sized images, few scripts, fonts that do not shift the page.
- Preview image and absolute URLs for WhatsApp and social sharing.

## Structured data
JSON-LD that matches what the visitor can see: Organization, Person, Product, Article, Course, BreadcrumbList, as fits. Never add ratings, prices or facts that are not on the page.

## Being quoted by AI answers
- Answer first: a clear 1 to 3 sentence answer under the heading, then the detail.
- Say plainly who, what, where and for whom. Same name and facts everywhere.
- Concrete, checkable facts with a source and a date. Original information beats rewritten general text.
- Decide with the owner which AI crawlers `robots.txt` allows. Letting search bots in and training bots in are separate choices.
- `llms.txt` is optional and unproven. Do not sell it as a ranking factor.

## Honesty
Promise no ranking. No keyword stuffing, no invented reviews, no hidden text, no mass thin pages. What needs the owner (Search Console, business profile, links from other sites) goes in a short list.
