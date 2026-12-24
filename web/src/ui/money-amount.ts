import "../legacy.ts";
import { COPPER_PER_GOLD, COPPER_PER_SILVER, formatMoney, roundedMoney } from "../prices.ts";

interface Coin {
  coin: string;
  value: number;
  classes: string;
}

interface MoneyAmountView {
  title: string | undefined;
  isNegative: boolean;
  coins: Coin[];
  exact: string;
}

function displayedCopper(copper: number, short: boolean | undefined): number {
  if (short) {
    return roundedMoney(copper);
  }
  return Math.round(copper);
}

function moneyCoins(shownCopper: number): Coin[] {
  const amount = Math.abs(shownCopper);
  const amounts = [
    { value: Math.floor(amount / COPPER_PER_GOLD), coin: "gold" },
    { value: Math.floor((amount % COPPER_PER_GOLD) / COPPER_PER_SILVER), coin: "silver" },
    { value: amount % COPPER_PER_SILVER, coin: "copper" }
  ];
  const shown: Coin[] = [];
  for (const part of amounts) {
    if (part.value === 0 && !(part.coin === "copper" && shown.length === 0)) {
      continue;
    }
    shown.push({ coin: part.coin, value: part.value, classes: "coin coin-" + part.coin });
  }
  return shown;
}

function exactMoneyText(copper: number): string {
  const amount = Math.abs(Math.round(copper));
  if (Math.round(copper) < 0) {
    return "minus " + formatMoney(amount);
  }
  return formatMoney(amount);
}

function exactMoneyTitle(copper: number, short: boolean | undefined): string | undefined {
  if (short && Math.abs(Math.round(copper)) !== Math.abs(displayedCopper(copper, short))) {
    return exactMoneyText(copper);
  }
  return undefined;
}

export function gainOf(net: number): number {
  return Math.max(0, -Math.round(net));
}

export function moneyAmountView(copper: number, short: boolean | undefined): MoneyAmountView {
  const shownCopper = displayedCopper(copper, short);
  return {
    title: exactMoneyTitle(copper, short),
    isNegative: shownCopper < 0,
    coins: moneyCoins(shownCopper),
    exact: exactMoneyText(copper)
  };
}
