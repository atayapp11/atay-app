import { one, run } from './db.js';

// Coins are whole numbers in the balance, but a share is often fractional: 40% of a 10 coin video
// minute is 4, 30% of a 25 coin gift is 7.5. The fraction is kept in users.coins_cent so nothing is
// rounded away, and it turns into a whole coin as soon as it adds up.
export function creditCent(userId, cent) {
  if (!cent) return 0;
  const recv = one('SELECT coins, coins_cent FROM users WHERE id=?', userId) || { coins: 0, coins_cent: 0 };
  const total = (recv.coins_cent || 0) + cent;
  const whole = Math.floor(total / 100);
  run('UPDATE users SET coins=coins+?, coins_cent=? WHERE id=?', whole, total % 100, userId);
  return whole;
}

export const shareCent = (coins, percent) => Math.round(coins * 100 * percent / 100);
