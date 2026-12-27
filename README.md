# Private Investments Tracker

An independent add-on for Wealthfolio.
Tested with Wealthfolio 3.14.1 web.

## Install

1. Download `family-toolkit-private-investments-0.1.0.zip` from [GitHub Releases](https://github.com/jarehart/wealthfolio-private-equity-tracker/releases/latest), or build it from source.
2. In Wealthfolio, open **Settings → Add-ons → Install from file**.
3. Select the installable ZIP, review the permissions, and open the add-on from the sidebar.

## Use

Open **Private Investments** to record an investment round, instrument, cost, or historical mark. Link an existing Wealthfolio alternative asset when it represents the same position. Import the synthetic `fixtures/private-investments/positions.csv` to try the preview with equity, SAFE, and debt examples. The tracker keeps estimated values, cash invested, and actual proceeds separately.

## Access and privacy

- `alternativeAssets.getAll` lists alternative assets in the active profile for linking.

[Privacy notes](PRIVACY.md)

## Build from source

Requires Node.js 22.18 or newer, pnpm 9.15.4, and Python 3.

```sh
pnpm install --frozen-lockfile
pnpm verify
```

The installable ZIP and SHA-256 checksum are written to `dist/`. Tests use synthetic data.

## License

[MIT](LICENSE) for the original add-on code. See the [third-party notices](THIRD_PARTY_NOTICES.md)
for bundled libraries. Wealthfolio supplies the host runtime.

[Made by Jonathan](https://jarehart.com/)
