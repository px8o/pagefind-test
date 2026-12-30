---
title: About the explorer
---

# About the explorer

This **unofficial prototype** lets you read and compare FedRAMP rules from **{{release}}**, updated {{updated}}. Check the [official FedRAMP site](https://www.fedramp.gov/2026/) before making a certification decision.

[Open Rules Explorer](explorer/index.md)

## Find a rule

Enter a full ID such as `CDS-CSO-UTC`, a prefix such as `CDS-CSO`, or a term such as `trust center`. Use quotation marks for an exact phrase. Results stay in source order. Use **Copy link** to share the filtered view, or follow a rule’s ID to link to it directly.

## Compare profiles

Choose a **Provider profile** to apply the certification type, class and Providers filters together. Selecting only type and class includes every matching audience. Rules without a class assignment appear when the class filter is clear.

Within one filter, any checked value can match. Different filters must match the same version of a rule. The count is the number of distinct rules. The numbers by a filter show how many rules match each option with the other filters applied.

A rule may have different text or force across profiles. **MAY** is an applicable permission. The path filter shows which paths a rule covers. It does not establish whether a path is open for a particular applicant. See [certification paths](https://www.fedramp.gov/2026/providers/start/path/).

## Source and scope

Only FedRAMP process rules (FRR) are indexed. Search runs on this device with Pagefind. The site is static and requires no account. Read the <a href="../documentation/">project documentation</a> for screenshots, implementation details, test results and limitations.

- [Latest rules and source downloads](https://www.fedramp.gov/2026/sources/rules/)
- [FedRAMP definitions](https://www.fedramp.gov/2026/definitions/)
- [Key Security Indicators](https://www.fedramp.gov/2026/reference/key-security-indicators/)
- [Rev5 Control Guidance](https://www.fedramp.gov/2026/reference/rev5-control-guidance/)
- [Full Rev5 Control Reference](https://www.fedramp.gov/2026/reference/controls/)
