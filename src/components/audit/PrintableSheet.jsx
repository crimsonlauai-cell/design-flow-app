import clsx from 'clsx';

// ---------------------------------------------------------------------------
// A printed audit sheet whose title block repeats on every page.
//
// A long sheet — the Foundation checklist runs to three A4 pages — must carry
// its heading on page 2 and 3, or a reviewer holding page 3 cannot tell which
// project, package or submission it belongs to. CSS has no "repeat this div"
// primitive, but browsers DO repeat a table's <thead> on every printed page, so
// the sheet is laid out as a one-column table: the title block in the head, the
// body in the body.
//
// On screen a single-cell table lays out exactly like the block it replaces, so
// this costs nothing visually.
// ---------------------------------------------------------------------------

export default function PrintableSheet({ header, children, className }) {
  return (
    <table className={clsx('print-sheet w-full border-collapse text-left', className)}>
      <thead className="print-heading">
        <tr>
          <td className="p-0 align-top font-normal">{header}</td>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="p-0 align-top">{children}</td>
        </tr>
      </tbody>
    </table>
  );
}
