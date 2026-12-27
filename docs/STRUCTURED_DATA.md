# Structured data (schema.org JSON-LD)

All structured data is built in `src/lib/seo/schema.ts` and assembled by `src/layouts/Base.astro` into **one `@graph` per page**. Pages pass their own entities with the `jsonld` prop and their breadcrumb trail with the `crumbs` prop.

## Shared entities (one `@id` each)

| Entity | `@id` | Where it is described in full |
|---|---|---|
| The Academy (`EducationalOrganization`) | `/#organization` | every page |
| The website (`WebSite`) | `/#website` | every page |
| ALA Certified Legal Assistant (`Course`) | `/qualification#course` | `/qualification`, `/curriculum` (with syllabus), `/pricing` |
| Membership (`Service`) | `/membership#service` | `/membership`, `/pricing` |

Every indexable page has exactly one page node: `WebPage`, `AboutPage`, `ContactPage`, `FAQPage`, `CollectionPage`, `ProfilePage` or `Article` (`{url}#webpage` or `{url}#article`), and a `BreadcrumbList` (`{url}#breadcrumb`) except the home page. Pages that are noindex carry no structured data.

## Rules

- **No invented facts.** No ratings, reviews, founding dates, founders, staff, addresses or accreditation. The credential is the Academy's own (`recognizedBy` the Academy), never described as regulated.
- **Prices come from settings** (`courseNode`, `membershipNode`). Courses and membership are not `Product`s.
- **Never publish a member's email or phone.** Directory profiles use `ProfilePage` + `Person` with town-level location only.
- **Profile links:** when an official profile goes live (LinkedIn, social accounts, directories), add its URL to `SAME_AS` in `src/lib/seo/schema.ts`.
- **When the legal entity is named**, add `legalName` (and, if published, `address`) to `organizationNode`.

Tests: `tests/unit/schema.test.ts`.
