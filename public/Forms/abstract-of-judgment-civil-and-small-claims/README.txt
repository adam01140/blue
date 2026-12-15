Abstract of Judgment (Civil and Small Claims)

Built by the publish-live-site skill from ej001-gui.json.
Open it through the dev server (npm start, or the flowchart-dev launch config):
  One question at a time: http://localhost:8080/live-sites/abstract-of-judgment-civil-and-small-claims/index.html?mode=question
  One section at a time: http://localhost:8080/live-sites/abstract-of-judgment-civil-and-small-claims/index.html?mode=section

By project id (the links to hand out - they follow the project, not this folder):
  One question at a time: http://localhost:8080/form/abstract-of-judgment-civil-and-small-claims/question.html?saved=12-15-26_10-43am
  One section at a time: http://localhost:8080/form/abstract-of-judgment-civil-and-small-claims/section.html?saved=12-15-26_10-43am

The PDFs are filled by the dev server's POST /edit_pdf, so opening index.html
as a file shows the form but cannot produce PDFs. This folder keeps its own
copies of the PDFs and of CountyLookup/ so it is complete on its own.
Rebuilding replaces this whole folder - do not edit it by hand.