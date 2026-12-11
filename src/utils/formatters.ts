export const FORMAT_CURRENCY = (amount: number): string => {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  })
    .format(amount)
    .replace('NGN', '₦');
};

export const FORMAT_NUMBER = (num: number): string => {
  return new Intl.NumberFormat('en-US').format(num);
};
