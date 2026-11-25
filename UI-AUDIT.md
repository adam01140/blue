# FormStar UI audit

*2026-11-19. Every public page, signed out and signed in (sample data), at 360, 390, 768, 1024, 1280 and
1440 px, with automated checks (overflow, overlap, clipped text, text contrast, hover states, tap
targets under 44 px, broken or squashed images, wrong font) plus a screenshot review of each page.*

Status: **Fixed** unless marked otherwise.

## Layout: things overlapping, spilling or misaligned

1. "Your documents" cards overlapped each other: `forms.js` forced every card to `min-width: 600px`,
   wider than its grid column. Rebuilt "Your forms" and "Your documents" as one card design
   (`fsSavedCard`) with no fixed widths.
2. Saved-form and document cards centered some text and left-aligned the rest; the checkbox floated
   over the corner. Now: icon, time and checkbox on one row, then code, title, details, one button.
3. The checkbox's tap area spilled 10 px past its card row.
4. Form codes broke across lines ("DV-" / "100") when status pills crowded them; pills now wrap
   below instead.
5. The phone filter chips stretched their panel past the screen edge.
6. The interview header on phones stacked the logo above the cart, and the cart button (56 px) clipped
   its own badge.
7. The interview footer on phones showed a lone logo and email beside a stray teal divider; now a
   centered logo, email and a row of links.
8. The phone menu was trapped inside the 64 px header (the header's blur made it the containing
   block); moved out of the header.
9. A global list rule pushed every second item down 4 px (hero checklist, step cards).
10. Lists were indented on phones (base rules out-ranked component resets); base rules now have zero
    specificity.
11. The four home categories fell into a 3 + 1 grid; now 2 x 2.
12. The "Why FormStar" text floated mid-column against a tall grid.
13. The hotline number wrapped mid-number ("1-" / "800-799-7233"); numbers never wrap now and are
    tappable.
14. The stacked hero photo was centered while its text was left-aligned.
15. The password and confirm-password fields had uneven spacing on phones.
16. Cart rows put a large Remove button under each item; Remove now sits under the price.

## Things blending into the background

17. White cards on a white page: the page is now blue-gray (`--fs-bg-page`), cards white with firmer
    borders and shadows.
18. Inner pages opened with a near-white band; they now open with a navy band (most with a photo).
19. Category accents: each kind of form has its own color edge, icon tile and filter dot.
20. The FAQ list, filter panels and sign-in card sat flat on the page; now white panels.
21. The "Free account" label on the sign-in panel was dark blue on navy (near invisible).
22. "All forms" in the filter used the brand gold accent by accident (variable name clash); category
    colors now use their own variables.
23. The footer's logo square disappeared into the navy footer; it has a faint outline now.
24. The preview-password page's navy background lost to the page background.

## Missing or weak interaction states

25. No hover on the "Remove everything from cart" text button or the sign-up terms checkbox.
26. Disabled gray "Coming soon" buttons looked broken; replaced with a quiet "Coming soon" note.
27. The current page in the menu was marked by an underline floating mid-header; now a gold bar on
    the header's bottom edge.
28. Signed in, "My forms" and "Sign out" looked like more menu links; now one account button (your
    initials) with Your forms, Your documents, Account settings and Sign out.
29. Back and Next in the interviews were bare arrows; they now say Back and Next.
30. The account menu's links go straight to the right section (or open Account settings).

## Touch targets under 44 px

31. Logo link (36 px), small buttons (40 px), filter chips (40 px), cart Remove (36 px), the
    "Remove everything" link (24 px). All at least 44 px on phones and touch screens now.

## Words and consistency

32. "Free" said twice on free forms (pill and price line); the price line now shows only on paid forms.
33. The search placeholder was cut off in the narrow sidebar ("Form name or num...").
34. Interview headers and footers used old names ("About Us", "Free Form", "Form-Star", "Log Out")
    and an extra Home link; the sync script now aligns them with the site, touching only the header
    and footer.
35. The footer's Help column left a gap where a hidden link's row still took space.
36. Phones showed the footer as one long column; now two.

## Earlier passes (same session)

The invisible hero headline, overlapping hero cards, cart icon off-screen on phones, steps running off
the page, the fake interface card in the hero, emoji icons, unverifiable claims ("70+ years", "10,000
users"), "Click Here" buttons, a raw "Cannot GET" error page, and every page's own copy of the CSS.

## Not fixed here (they live in the form generator or need a decision)

- ~~The fee waiver interview showed "This field is required" before you answered~~ Fixed in the generator
  (`tools/FormWiz GUI/generate.js`): an unanswered question says so only once you leave it or press Next.
  The fee waiver itself was rebuilt from scratch through the pipeline (FW-001, March 2026 revision).
- ~~Domestic violence interviews need the Quick exit button too~~ Done: `scripts/sync-layout.js` adds it to
  every interview in a safety category; on phones it sits in the header bar.
- **Sign-up asks for a home address**, which the plan says domestic violence filers shouldn't need.
  Product decision.
- **Two support addresses** (formstarhelp@ vs formstarhelpdesk@gmail.com) and a Gmail address for a
  business; pick one domain address.
- **Signed-in flows were checked with sample data**, not a real account; try them once signed in.
