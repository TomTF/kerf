//! Which contact stopped a probe, on a machine with ohmic sensing: the shield of the torch itself
//! (`toolsetter_pin`) or the switch of the floating head (`pin`). FluidNC stops `G38.2` at the
//! first of the two and does not say which. They trigger the switch travel apart (1.5 mm), so the
//! height of the sheet depends on it.
//!
//! Kerf writes every probe as three lines and looks at the inputs twice:
//!
//! ```text
//! G38.2 Z-15 F1000     1st look: the torch stands where it stopped, pressed on (2.3 mm at F1000)
//! G53 G0 Z#5063        2nd look: it is back where the contact closed
//! G10 L20 P1 Z-1.5     goes out as written, or with Z0: the shield itself touched
//! ```
//!
//! The first look alone does not tell: braking takes longer than the switch travel, so the switch
//! may have closed too, whichever came first. Back at the contact it is closed only if it was the
//! one that stopped the probe.

use crate::status::Pins;
use serde::Serialize;

/// The contact that stopped a probe.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Contact {
    Ohmic,
    Float,
}

/// The second line of a probe of Kerf.
const BACK: &str = "G53 G0 Z#5063";

/// `lines[index]` is a probe after which Kerf can tell the contact: the way back follows it.
pub fn is_probe(lines: &[String], index: usize) -> bool {
    lines[index].trim_start().starts_with("G38.2 ")
        && lines.get(index + 1).is_some_and(|l| l.trim() == BACK)
}

/// Puts Z0 where a probe of Kerf stopped, less the switch travel.
fn sets_height(line: &str) -> bool {
    line.trim_start().starts_with("G10 L20 P1 Z")
}

/// The contact by the inputs `pressed` on the sheet and `back` at the place of the contact;
/// `None` when they do not tell, and then nobody knows how high the sheet is.
pub fn contact(pressed: Pins, back: Pins) -> Option<Contact> {
    if back.probe {
        Some(Contact::Float)
    } else if pressed.toolsetter || back.toolsetter {
        Some(Contact::Ohmic)
    } else {
        None
    }
}

/// The line that sets the height after a probe stopped `by`; a file is written for the switch.
pub fn height_line(line: &str, by: Contact) -> &str {
    if by == Contact::Ohmic && sets_height(line) {
        "G10 L20 P1 Z0"
    } else {
        line
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pins(s: &str) -> Pins {
        Pins {
            probe: s.contains('P'),
            toolsetter: s.contains('T'),
            ..Pins::default()
        }
    }

    /// The same table as in `ui/src/lib/job/contact.test.ts`.
    #[test]
    fn the_contact_that_stopped_the_probe() {
        for (pressed, back, by) in [
            // Ohmic, stopped before the switch closed.
            ("T", "T", Some(Contact::Ohmic)),
            // Off the sheet by a hair on the way back.
            ("T", "", Some(Contact::Ohmic)),
            // It ran on far enough to close the switch as well.
            ("PT", "T", Some(Contact::Ohmic)),
            ("PT", "", Some(Contact::Ohmic)),
            // Only the switch.
            ("P", "P", Some(Contact::Float)),
            // The shield found bare metal only after the switch had stopped the probe.
            ("PT", "PT", Some(Contact::Float)),
            ("PT", "P", Some(Contact::Float)),
            ("P", "", None),
            ("", "", None),
        ] {
            assert_eq!(contact(pins(pressed), pins(back)), by, "{pressed}/{back}");
        }
    }

    #[test]
    fn only_the_height_of_an_ohmic_contact_changes() {
        let l = "G10 L20 P1 Z-1.5";
        assert_eq!(height_line(l, Contact::Float), l);
        assert_eq!(height_line(l, Contact::Ohmic), "G10 L20 P1 Z0");
        assert_eq!(height_line("G0 Z5", Contact::Ohmic), "G0 Z5");
    }

    #[test]
    fn a_probe_of_kerf() {
        let of = |t: &str| t.lines().map(str::to_owned).collect::<Vec<_>>();
        assert!(is_probe(&of("G38.2 Z-15 F1000\nG53 G0 Z#5063"), 0));
        assert!(!is_probe(&of("G38.2 Z-15 F1000\nG92 Z0"), 0));
        assert!(!is_probe(&of("G38.2 Z-15 F1000"), 0));
        assert!(!is_probe(&of("G0 Z5\nG53 G0 Z#5063"), 0));
    }
}
