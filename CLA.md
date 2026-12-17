# Contributor License Agreement

> **Draft. Have a lawyer review this before accepting outside contributions.**

Thank you for contributing to Loomwork. This agreement explains the rights you give the project for your
contributions. It lets the project keep offering Loomwork under the AGPL-3.0 and MIT licenses, and under a
commercial license (see [COMMERCIAL.md](COMMERCIAL.md)), without asking every contributor again.

"**Steward**" means Brent Ferree, who holds the Loomwork copyright.
"**Contribution**" means any work you submit to the Loomwork repository: code, documentation, content or
anything else.

1. **You keep your copyright.** You remain the owner of your Contributions.
2. **Copyright license.** You grant the Steward, and those who receive software from the Steward, a perpetual,
   worldwide, non-exclusive, no-charge, royalty-free, irrevocable license to use, copy, modify, publicly
   display, publicly perform, sublicense and distribute your Contributions and derivative works, under any
   license, including open-source and commercial licenses.
3. **Patent license.** You grant the Steward, and those who receive software from the Steward, a perpetual,
   worldwide, non-exclusive, no-charge, royalty-free, irrevocable patent license to make, use, sell, offer for
   sale, import and otherwise transfer your Contributions, for patent claims you can license that your
   Contribution infringes alone or in combination with the work it was submitted to.
4. **Open-source promise.** The Steward will keep every Contribution available under the open-source license of
   the folder it was contributed to (AGPL-3.0-only or MIT).
5. **Your right to contribute.** You confirm that each Contribution is your original work, or that you have the
   right to submit it under this agreement, and that, if your employer has rights in it, they have agreed.
   You will say so in the pull request if any part comes from someone else, with its license.
6. **No warranty.** Contributions are provided "as is", without warranties or conditions of any kind.

## How to sign

Add this line to the description of your first pull request, with your GitHub username:

```
I have read the Loomwork Contributor License Agreement (CLA.md) and I agree to it. (@your-username)
```

A check on every pull request (the **CLA** workflow) confirms that each commit author has agreed: by that line
in the description, or because they signed in an earlier pull request. It re-runs when you edit the description.
Commit with an email address that is on your GitHub account, so your commits can be matched to you.

After merging a first-time contributor's pull request, a maintainer adds them to `.github/cla-signatures.json`
(`{"login": "...", "pr": 123, "date": "YYYY-MM-DD"}`), so later pull requests don't need the line again.
