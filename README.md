# GTM dashboard

An open-source, self-learning outbound dashboard for founders. It researches accounts, drafts
emails and LinkedIn notes for you to approve, and learns from replies. It is a static website:
your browser holds your database, your own AI key and your Google sign-in. Nothing is sent
without your approval.

- Run your own copy for free: [docs/SELF_HOST.md](docs/SELF_HOST.md)
- How the project is built: [docs/INDEX.md](docs/INDEX.md)

## Compliance responsibilities

If you run your own copy, you are the sender and these are yours:

- **Opt-outs:** honour every opt-out at once. The app adds an unsubscribe link to every email,
  keeps a do-not-email list that survives deletion and restore, and never lets you turn this off.
- **Legal footer:** enter your real company name and postal address; the app refuses to send
  without a legal footer with a postal address.
- **Consent and lawful basis:** only contact people you may lawfully contact where they are
  (for example GDPR, PECR, CASL, CAN-SPAM). The app shows region hints; the decision is yours.
- **Google limits:** in Testing mode at most 100 test users can sign in, and sign-ins end after
  7 days. Going past that needs Google's app verification (free).
- **Data requests:** answer access and deletion requests within 30 days with the "Your data" page.
- **Your AI key:** each founder uses their own key and pays their own usage.

No paid service, card or vendor is needed to run it.
