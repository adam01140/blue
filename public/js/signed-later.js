/* Papers signed later, in front of a notary, a judge or witnesses: the date beside the signature is left blank, to be
   written in by hand on the day the paper is signed (December 2, 2026).

   An interview fills a signature date from today's date (a join of current_date: generate.js fwDateDerivedIds), which
   is right for a declaration signed under penalty of perjury when it's printed and wrong for a paper signed days later
   in front of someone: EJ-100 printed the day the forms were made beside a signature the notary watches later (R4
   persona review). For a paper listed here, every box the page would fill from today (other than a length of time
   worked out from today, like an age) is left out of what it posts (fwPrintedValues). "fields" can name boxes to
   leave blank even when they aren't filled from today.

   Keyed by the form's code, as the interview names it in __PROJECT_FORMS__ ("EJ-100"; a copy like "DE-131 (first
   codicil)" is "DE-131"). Decide an entry from the paper's own instructions, and say where in "source".

   "wholePacket": true on a form only one packet makes (ADOPT-203) leaves the dates blank on every paper that packet's
   page makes, not only that form's (fwSignedLaterEntry; a paper with an entry of its own keeps it). The owner chose it
   for the adoption packet after the outside review of ADOPT-203 (December 10, 2026, item 12).

   This file is loaded by FormWiz GUI/gui.html, and generate.js writes it into every page it builds. The website's
   copy, website/public/js/signed-later.js, must be the same file (copy it after a change): every published
   interview loads it (website/public/js/interview.js, printedValues), so a change reaches pages built before it.
   tests/printed-values.test.js checks the two match and that the papers listed leave their dates blank. */
(function (root) {
  root.fwSignedLater = {
    "EJ-100": {
      "before": "a notary",
      "source": "EJ-100 (Rev. July 1, 2014), footnote **: \"A separate notary acknowledgment must be attached for each signature.\" The guide (data/guides/ej-100.json): \"Don't sign it yet. Take it to a notary and sign it there.\""
    },
    "DE-305": {
      "before": "a notary",
      "source": "DE-305 page 2 carries the California certificate of acknowledgment the notary completes for each declarant."
    },
    "ADOPT-210": {
      "before": "the judge, at the adoption hearing",
      "source": "ADOPT-210: \"most signatures on this form must be completed in front of a judge\" at the hearing (item 5 may be signed before it). The interview dates them the hearing day when it is known, never today."
    },
    "ADOPT-203": {
      "before": "no one in particular: each person writes the date by hand on the day they sign",
      "wholePacket": true,
      "source": "Owner's decision after the outside review of ADOPT-203 (December 10, 2026, item 12): the adoption papers are signed at home by different people on different days (the adopting parent, a spouse or partner, each birth parent, a lawyer), and a printed date crossed out on a sworn paper invites questions. Every paper the stepparent or relative adoption packet makes leaves its dates blank, and its checklist says to date each one the day it is signed."
    },
    "ADOPT-225": {
      "before": "a judge",
      "source": "ADOPT-225: \"This form was completed in writing and recorded before me\" (the judge's certificate)."
    },
    "FS-RLT1": { "before": "a notary", "source": "FS-RLT1 carries a notary's certificate of acknowledgment; FS-SIGN: \"Sign these in front of the notary: the trust, the Certification of Trust, and the General Assignment\"." },
    "FS-RLT2": { "before": "a notary", "source": "FS-RLT2 carries a notary's certificate of acknowledgment (FS-SIGN)." },
    "FS-COT": { "before": "a notary", "source": "FS-COT carries a notary's certificate of acknowledgment (FS-SIGN)." },
    "FS-COT2": { "before": "a notary", "source": "FS-COT2 carries a notary's certificate of acknowledgment (FS-SIGN)." },
    "FS-GA": { "before": "a notary", "source": "FS-GA carries a notary's certificate of acknowledgment (FS-SIGN)." },
    "FS-DEED": { "before": "a notary", "source": "FS-DEED carries a notary's certificate of acknowledgment (FS-SIGN: deeds are signed at the notary)." },
    "FS-DEED2": { "before": "a notary", "source": "FS-DEED2 carries a notary's certificate of acknowledgment." },
    "FS-DEED3": { "before": "a notary", "source": "FS-DEED3 carries a notary's certificate of acknowledgment." },
    "FS-POA": { "before": "a notary", "source": "FS-POA carries a notary's certificate of acknowledgment (FS-SIGN)." },
    "FS-POA2": { "before": "a notary", "source": "FS-POA2 carries a notary's certificate of acknowledgment (FS-SIGN)." },
    "FS-POW": { "before": "two witnesses", "source": "FS-POW item 5: \"I sign this will ... and declare to the witnesses who sign below that it is my will\"; the witnesses sign \"in their presence\"." },
    "FS-POW2": { "before": "two witnesses", "source": "FS-POW2 item 5: signed and declared to the two witnesses who sign below." },
    "FS-AHCD": { "before": "two witnesses or a notary", "source": "FS-AHCD: \"The form shall be signed by two qualified witnesses or acknowledged before a notary public.\"" },
    "FS-AHCD2": { "before": "two witnesses or a notary", "source": "FS-AHCD2: \"The form shall be signed by two qualified witnesses or acknowledged before a notary public.\"" }
  };
})(typeof window !== 'undefined' ? window : globalThis);
