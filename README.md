# Nova: daily English speaking practice

A free, static web app for Bengali speakers: 30 lessons, listen-and-repeat, and a spoken conversation that corrects mistakes in Bengali.

- No build step and no server. Open `index.html` through any static host.
- Best in Google Chrome (speech recognition).
- Without a key: no AI. LanguageTool checks grammar and lesson questions keep the talk going.
- With your own free Gemini API key (Settings): AI replies every turn, within Google's free limits. The key stays in your browser. Never commit a key to this repository.

How a turn works: you answer, Nova gives the better sentence, you repeat it, then a new question comes.

The Beginner tab needs no key: 30 days of easy questions with the answer, its sound in Bengali letters and its meaning on the screen.

Files: `beginner.js` (Beginner lessons), `lessons.js` (lessons), `coach.js` (Bengali meanings, sample answers, common mistakes), `app.js` (logic), `style.css` (design).
