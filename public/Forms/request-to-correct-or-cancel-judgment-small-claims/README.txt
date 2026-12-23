Request to Correct or Cancel Judgment (Small Claims)

Built by the publish-live-site skill from sc108-gui.json.
Open it through the dev server (npm start, or the flowchart-dev launch config):
  One question at a time: http://localhost:8080/live-sites/request-to-correct-or-cancel-judgment-small-claims/index.html?mode=question
  One section at a time: http://localhost:8080/live-sites/request-to-correct-or-cancel-judgment-small-claims/index.html?mode=section

By project id (the links to hand out - they follow the project, not this folder):
  One question at a time: http://localhost:8080/form/request-to-correct-or-cancel-judgment-small-claims/question.html?saved=12-21-26_10-04pm
  One section at a time: http://localhost:8080/form/request-to-correct-or-cancel-judgment-small-claims/section.html?saved=12-21-26_10-04pm

The PDFs are filled by the dev server's POST /edit_pdf, so opening index.html
as a file shows the form but cannot produce PDFs. This folder keeps its own
copies of the PDFs and of CountyLookup/ so it is complete on its own.
Rebuilding replaces this whole folder - do not edit it by hand.