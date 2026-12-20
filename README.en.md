<p align="right"><a href="README.md">简体中文</a> · <strong>English</strong></p>

<p align="center">
  <img src="docs/img/readme/en/hero.gif" width="100%" alt="IntoAI, a Chrome extension for new grads applying to AI roles: save jobs, tailor your resume, fill applications, prep for interviews">
</p>

**IntoAI is a Chrome extension for new grads applying to AI roles.** Save jobs, tailor your resume, fill in applications and prep for interviews in one place, for job posts in Chinese or English. Your data stays on your computer, and text is generated with your own Claude API key.

> The extension's interface is in Chinese. Illustrations on this page are translated.

[Install](#install) · [First run](#first-run) · [Cost](#cost) · [Data and privacy](#data-and-privacy)

## What it does

### 1. Save jobs

<p align="center">
  <img src="docs/img/readme/en/collect.svg" width="100%" alt="The overlay on a job page shows a match score of 83, split into skills, experience, education and domain">
</p>

Click the toolbar icon on a job page and an overlay opens in the top right. Save the job, and IntoAI grabs the description, compares it with your resume, and shows a match score with your strengths and gaps.

### 2. Tailor your resume

<p align="center">
  <img src="docs/img/readme/en/tailor.svg" width="100%" alt="The original resume line on the left; the suggested edit on the right with its reason and source">
</p>

Get suggestions line by line. Accept them, dismiss them, or type straight onto the page. The exported PDF uses the same layout you see on screen.

### 3. Fill in applications

<p align="center">
  <img src="docs/img/readme/en/fill.svg" width="100%" alt="Known fields are filled in, expected salary is left blank, and you click submit yourself">
</p>

One click fills the current page and uploads your resume. Anything missing from your profile stays blank and is pointed out. It never clicks Submit or Next. For open-ended questions, it can draft a reference answer for you to edit before filling it in.

### 4. Prep for interviews

<p align="center">
  <img src="docs/img/readme/en/prep.svg" width="100%" alt="Three mock interview cards, based on interview notes, the job post, and a gap in your background">
</p>

Paste in interview notes from other candidates and get a set of mock questions. Each one states what it is based on, with an outline and a sample answer, and you can practice them as flashcards.

### The real interface

<p align="center">
  <img src="docs/img/readme/en/gallery.webp" width="100%" alt="Real screenshots of the extension: resume editor, dashboard and interview prep">
</p>

The dashboard shows application progress and today's to-dos. The New Jobs page looks up new openings in mainland China at NVIDIA, Intel and Apple, and scores them.

<sub>The people, experience and jobs in the examples are fictional. The four images above are illustrations; this one shows real screenshots.</sub>

## No made-up claims

<p align="center">
  <img src="docs/img/readme/en/honest.svg" width="100%" alt="Statements with a source go into the text; anything else is only suggested and you decide">
</p>

Every statement about you in a resume or interview answer should trace back to a source. This is done through writing rules given to the model, with no automatic check afterwards, so **read everything before you send it**.

Open-ended application questions are the exception: personal details missing from your profile are written as examples, and the interface reminds you to replace them. Full rules are in section 2 of [`docs/product.md`](docs/product.md) (in Chinese).

## Install

You need Chrome and [Node.js](https://nodejs.org) 22 or later.

```bash
git clone https://github.com/ziyu-llm/job-application-kit.git
cd job-application-kit
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode** in the top right.
2. Click **Load unpacked** and choose the `.output/chrome-mv3` folder in the project. The name starts with a dot, so macOS hides it by default; press `Command + Shift + .` in the file picker to show it.
3. Click the IntoAI icon in the toolbar. On a regular web page it opens the overlay; on Chrome's own pages it opens the main page.

## First run

1. **Add your API key**: main page → 设置 (Settings) → API key. Create a key in the [Claude Console](https://platform.claude.com/settings/keys).
2. **Import your resume**: main page → 我的资料 (My profile). Upload a PDF or Word file, or paste the text. You can keep one in Chinese and one in English. Anything it could not recognize is listed for you to fix.
3. **Add common application details** such as phone, email, degree and start date. Autofill uses these.

## Cost

The extension is free. Claude usage is billed to you by Anthropic. These figures were measured in December 2026; your bill is what counts.

| Action | Approximate cost |
|---|---|
| Import one PDF resume | US$0.15–0.45 |
| Generate one match score | US$0.05 |
| Edit on the page, preview, export PDF, autofill | Free |

## Data and privacy

<p align="center">
  <img src="docs/img/readme/en/privacy.svg" width="100%" alt="Everything is stored locally; data leaves only for the Claude API, new-job searches, and the form you opened">
</p>

- **To the Claude API**: the resume, profile, job descriptions and interview notes needed for each request. When you import a PDF resume, an image of each page is also sent to check the layout.
- **To the NVIDIA, Intel and Apple career sites**: search terms when you look up new jobs, without your profile.
- **Into the application form you opened**: only after you click autofill. Only visible fields are filled; hidden ones are skipped.

Your API key is stored only on your computer and is left out of backups. You can export and import backups in Settings.

<details>
<summary>Permissions and why they are needed</summary>

| Permission | What it is for |
|---|---|
| Read and change all your data on all websites | Showing the overlay, reading job descriptions and filling forms. Page content is processed locally; a job description goes to Claude only after you save the job or generate something |
| `storage`, `unlimitedStorage` | Storing data locally. Each job can keep its own resume file, so the default 10 MB is not enough |
| `scripting` | Adding the page-reading and form-filling scripts to the tab where you clicked the icon |

</details>

## Known limits

- Chrome only, Claude only.
- Autofill has been tried on Greenhouse, Ashby, Lever, Workday, Moka and Feishu Recruiting. Other sites use general rules and may have fewer fields filled.
- The model checks the layout of imported PDF resumes against the page, so two imports can differ slightly. If numbers in a PDF cannot be read, upload a Word file instead.
- LinkedIn pages are not read automatically.

## Contributing

Start with [`AGENTS.md`](AGENTS.md) (in Chinese). It covers the product, the architecture and the common commands.

## License

[AGPL-3.0](LICENSE). The bundled typesetting compiler and fonts have their own licenses, see `assets/typst/licenses/`.

The NVIDIA, Intel and Apple logos in the interface are trademarks of their respective owners and are used only to show which company a job is from.
