import { PinPadScreen } from './PinPadScreen';

export function PayoutPinModal({
  userName,
  avatarUrl,
  phone,
  hasPin,
  onVerified,
  onPinSet,
  onClose,
}: {
  title?: string;
  subtitle?: string;
  allowPassword?: boolean;
  userName?: string;
  avatarUrl?: string | null;
  phone?: string;
  hasPin?: boolean;
  onVerified: () => void;
  onPinSet?: () => void;
  onGoSettings?: () => void;
  onClose: () => void;
}) {
  return (
    <PinPadScreen
      userName={userName}
      avatarUrl={avatarUrl}
      phone={phone}
      hasPin={hasPin}
      onVerified={onVerified}
      onPinSet={onPinSet}
      onClose={onClose}
    />
  );
}
