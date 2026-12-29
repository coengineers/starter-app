import { Link } from "@tanstack/react-router";
import { brand } from "../brand";
import { PageHeading } from "./primitives";
export function NotFound() {
  return (
    <>
      <PageHeading
        eyebrow={brand.notFoundEyebrow}
        title={brand.notFoundHeading}
      >
        {brand.notFoundDescription}
      </PageHeading>
      <Link className="primary" to="/">
        Back to overview
      </Link>
    </>
  );
}
