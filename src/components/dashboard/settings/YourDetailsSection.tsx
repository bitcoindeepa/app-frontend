"use client";

import { CellChevron } from "@/components/ui/cell";
import { List, ListRow, Section } from "@/components/ui/section";
import { useCeyPassManageUrl } from "@/hooks/query/useCeyPass";
import { haptic, usePlatform } from "@/platform";
import { Icon } from "./icons";

/**
 * Name, email, address and ID live in CeyPass, not here: one link to
 * change them there. Hidden until the backend gives CeyPass's address.
 */
export function YourDetailsSection() {
  const manageUrl = useCeyPassManageUrl();
  const platform = usePlatform();
  if (!manageUrl) return null;
  return (
    <Section title="Your details">
      <List>
        <ListRow
          onClick={() => {
            haptic.impact("light");
            platform.openLink(manageUrl);
          }}
          icon={<Icon name="user" className="text-link" />}
          title={<span className="text-link">Manage in CeyPass</span>}
          subtitle="Name, email, address and ID"
          after={<CellChevron />}
        />
      </List>
    </Section>
  );
}
