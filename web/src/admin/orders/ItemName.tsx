/** An item's name, as a link to it on SHEIN or to the cart it is in. */
export function ItemName({
  item: { description, sheinUrl },
  cartUrl,
  number,
}: {
  item: { description: string | null; sheinUrl: string | null };
  cartUrl: string | null;
  /** Its place in the list, for items without a description. */
  number: number;
}) {
  const url = sheinUrl ?? cartUrl;
  const name = description ?? `Item ${number}`;
  if (url === null) return <strong className="wrap-anywhere">{name}</strong>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="font-bold wrap-anywhere underline underline-offset-[3px]"
    >
      {name}
      {sheinUrl ? ' on SHEIN' : ' in the cart'}
    </a>
  );
}
