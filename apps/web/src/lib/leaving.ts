// "Atualizar agora" reloads the page on purpose: what is waiting to be sent stays
// in the local database, so the question about closing the window is not asked.
let onPurpose = false;

export function leaveOnPurpose(): void {
  onPurpose = true;
}

export function isLeavingOnPurpose(): boolean {
  return onPurpose;
}
