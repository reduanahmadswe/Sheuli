// Switching between Personal and Business changes the menu and how replies
// work, so it takes typing a word rather than one tap.
import ConfirmWord from './ConfirmWord.jsx';
import { tr } from '../lib/i18n.js';

export default function ConfirmTypeChange({ to, onConfirm, onClose }) {
  const business = to === 'business';
  return (
    <ConfirmWord
      title={business ? tr('Are you sure you want to switch to Business?') : tr('Are you sure you want to switch to Personal?')}
      text={
        business
          ? tr('Replies will answer customers about your business. Orders, products and email appear in the menu.')
          : tr('Orders, products and email leave the menu and replies become personal. Your saved data is kept.')
      }
      word="sure"
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
