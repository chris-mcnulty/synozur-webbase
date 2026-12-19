// A separate document: no SPA analytics, referrers, service-worker caching or
// third-party scripts before the fragment has been removed from history.
export const reviewPage = /* HTML */ `<!doctype html>
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width,initial-scale=1" />
      <title>Review your enquiry | The Synozur Alliance</title>
      <style>
        :root {
          color-scheme: light dark;
          font:
            17px/1.55 Inter,
            system-ui,
            sans-serif;
          background: light-dark(#f6f4fb, #0b0b1a);
          color: light-dark(#211633, #faf8ff);
        }
        main {
          max-width: 36rem;
          margin: 4vh auto;
          padding: clamp(1rem, 5vw, 3rem);
          border: 1px solid #937db766;
          border-radius: 1.5rem;
          background: light-dark(white, #161527);
        }
        strong,
        a {
          color: light-dark(#6815c8, #c9a4ff);
        }
        h1 {
          line-height: 1.15;
          letter-spacing: -0.04em;
        }
        label {
          display: block;
          margin: 1rem 0;
        }
        input:not([type="checkbox"]):not([type="radio"]),
        textarea {
          display: block;
          width: 100%;
          padding: 0.7rem;
          box-sizing: border-box;
          background: transparent;
          border: 1px solid #978dae;
          color: inherit;
          border-radius: 0.5rem;
          font: inherit;
        }
        button {
          font: inherit;
          font-weight: 600;
          background: #751ade;
          color: white;
          padding: 0.7rem 2rem;
          border: 0;
          border-radius: 0.5rem;
          cursor: pointer;
        }
        button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
        :focus-visible {
          outline: 3px solid #a568f0;
          outline-offset: 3px;
        }
        fieldset {
          margin: 1rem 0;
          border: 1px solid #978dae;
          border-radius: 0.5rem;
          min-inline-size: 0;
        }
        fieldset label {
          margin: 0.5rem 0;
          cursor: pointer;
        }
        input[type="radio"],
        input[type="checkbox"] {
          accent-color: #751ade;
          width: 1.15rem;
          height: 1.15rem;
          vertical-align: middle;
        }
      </style>
    </head>
    <body>
      <main>
        <strong>The Synozur Alliance</strong>
        <h1>Review your enquiry</h1>
        <p>
          This temporary draft has not been submitted. Review and edit the
          details below. This private link expires after 30 minutes and does not
          book a meeting.
        </p>
        <noscript
          >Enable JavaScript and reopen your private link to review.</noscript
        >
        <form hidden autocomplete="off" method="post">
          <label
            >Name<input name="name" minlength="2" maxlength="200" required
          /></label>
          <label
            >Company<input
              name="company"
              minlength="2"
              maxlength="200"
              required
          /></label>
          <label
            >Email<input name="email" type="email" maxlength="320" required
          /></label>
          <fieldset>
            <legend>Enquiry type</legend>
            <label
              ><input
                type="radio"
                name="inquiryType"
                value="general"
                required
              />
              General inquiry</label
            >
            <label
              ><input
                type="radio"
                name="inquiryType"
                value="consulting"
                required
              />
              Consulting engagement</label
            >
            <label
              ><input
                type="radio"
                name="inquiryType"
                value="partnership"
                required
              />
              Partnership</label
            >
            <label
              ><input
                type="radio"
                name="inquiryType"
                value="software-support"
                required
              />
              Software support</label
            >
          </fieldset>
          <label
            >Message<textarea
              name="message"
              rows="6"
              minlength="10"
              maxlength="4970"
              required
            ></textarea>
          </label>
          <label hidden style="display:none"
            >Website<input name="website" tabindex="-1"
          /></label>
          <p>
            Synozur stores sent details and uses email and CRM services to route
            and respond to your enquiry. The link can be used by anyone who has
            it. Keep it private. Unsent drafts expire automatically.
            <a href="/privacy" target="_blank" rel="noreferrer"
              >Privacy policy</a
            >
          </p>
          <label
            ><input type="checkbox" name="marketing" /> Send me marketing
            updates (optional)</label
          >
          <label
            ><input type="checkbox" name="confirm" required /> I’ve reviewed
            this enquiry and want to send it to Synozur.</label
          >
          <div id="check"></div>
          <p id="expiry"></p>
          <button disabled>Send</button>
        </form>
        <p id="notice" role="status" aria-live="polite"></p>
        <a href="/contact">Contact Synozur</a>
      </main>
      <script>
        (async () => {
          let token = location.hash.slice(1);
          history.replaceState(null, "", location.pathname);
          const form = document.querySelector("form"),
            button = form.querySelector("button"),
            notice = document.querySelector("#notice");
          let challenge = "",
            busy = false,
            timer;
          function close(message) {
            clearTimeout(timer);
            token = "";
            form.reset();
            form.remove();
            notice.textContent = message;
          }
          window.addEventListener("pagehide", () =>
            close("Reopen the original private link to review."),
          );
          async function post(path, body) {
            const r = await fetch("/api/enquiries/" + path, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...body, token }),
              credentials: "omit",
              cache: "no-store",
              referrerPolicy: "no-referrer",
              redirect: "error",
              signal: AbortSignal.timeout(30000),
            });
            return [r.status, await r.json()];
          }
          if (!token)
            return close("Open the full private link from your assistant.");
          try {
            const [status, d] = await post("open", {});
            if (status !== 200) return close(d.error);
            if (!token) return;
            for (const [field, value] of Object.entries(d.data))
              form.elements.namedItem(field).value = value;
            form.hidden = false;
            const until = new Date(d.expiresAt);
            document.querySelector("#expiry").textContent =
              "Expires " + until.toLocaleString();
            timer = setTimeout(
              () => {
                if (!busy) close("Draft expired. Nothing sent.");
              },
              Math.max(0, until - Date.now()),
            );
            if (!d.siteKey) {
              notice.textContent =
                "Bot check unavailable. Sending is disabled. Nothing has been submitted.";
              return;
            }
            const reset = () => {
              challenge = "";
              button.disabled = true;
              notice.textContent = "Complete the bot check before sending.";
            };
            form.onsubmit = async (e) => {
              e.preventDefault();
              if (busy || !challenge) return;
              busy = true;
              button.disabled = true;
              notice.textContent = "Sending…";
              const { website, confirm, marketing, ...data } =
                Object.fromEntries(new FormData(form));
              try {
                const [code, result] = await post("send", {
                  data,
                  website,
                  confirm: !!confirm,
                  marketingOptIn: !!marketing,
                  turnstileToken: challenge,
                });
                if (code === 200 && result.status === "received")
                  return close(
                    "Synozur received your enquiry. No appointment was booked.",
                  );
                if (code === 410 || code === 502) return close(result.error);
                if (Date.now() >= until) return close("Draft expired.");
                busy = false;
                reset();
                turnstile.reset();
                notice.textContent = result.error;
              } catch {
                close(
                  "Receipt unknown. Please contact Synozur before trying again.",
                );
              }
            };
            const script = document.createElement("script");
            script.src =
              "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            script.onload = () =>
              turnstile.render("#check", {
                sitekey: d.siteKey,
                action: "enquiry_review",
                cData: d.challenge,
                size: "flexible",
                callback: (t) => {
                  challenge = t;
                  button.disabled = busy;
                  notice.textContent = "";
                },
                "expired-callback": reset,
                "error-callback": reset,
              });
            script.onerror = () =>
              (notice.textContent = "Bot check unavailable. Nothing sent.");
            document.head.append(script);
          } catch {
            close(
              "Unable to load this draft. Reopen your private link to try again.",
            );
          }
        })();
      </script>
    </body>
  </html>`;
