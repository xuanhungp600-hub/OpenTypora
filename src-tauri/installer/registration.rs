//! Per-user registration. Stage the complete registry change in one Windows
//! transaction. Dropping it before commit leaves the original keys untouched.
use super::{same, Path, Result, EXE, INVALID, UNKNOWN};
use std::{collections::BTreeSet, io};
use winreg::{
    enums::{KEY_READ, KEY_WRITE, REG_CREATED_NEW_KEY},
    transaction::Transaction,
    RegKey, HKCU,
};

const REGISTRY: i32 = 18;
const CONFLICT: i32 = 23;
const OWNER: &str = "org.inkfold.editor.open.v1";
const MARK: &str = "InkFoldCreatedBranch";
const VENDOR: &str = "InkFold contributors";
const EXTENSIONS: &[&str] = &[
    "md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "mdtxt", "mtext", "mdx", "qmd", "rmd", "txt",
];
const APP_VALUES: &[&str] = &[
    "MainBinaryName",
    "Publisher",
    "DisplayName",
    "DisplayVersion",
    "DisplayIcon",
    "InstallLocation",
    "UninstallString",
    "EstimatedSize",
    "NoRepair",
    "NoModify",
];

pub struct Registry {
    tx: Transaction,
    product: String,
    apps: String,
    classes: String,
}

fn reg<T>(value: io::Result<T>) -> Result<T> {
    value.map_err(|_| REGISTRY)
}
fn optional<T>(value: io::Result<T>) -> Result<Option<T>> {
    match value {
        Ok(v) => Ok(Some(v)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(REGISTRY),
    }
}
fn string(key: &RegKey, name: &str) -> Result<String> {
    Ok(optional(key.get_value(name))?.unwrap_or_default())
}
fn clear_values(key: &RegKey, names: &[&str]) -> Result<()> {
    for name in names {
        optional(key.delete_value(name))?;
    }
    Ok(())
}
fn empty(key: &RegKey) -> Result<bool> {
    let info = reg(key.query_info())?;
    Ok(info.sub_keys == 0 && info.values == 0)
}

impl Registry {
    pub fn new(scope: &str, old: Option<&Path>) -> Result<Self> {
        // Never accept an arbitrary registry key as a command-line argument.
        let (product, apps, classes) = if scope == "current-user" {
            (
                format!(r"Software\{VENDOR}\InkFold"),
                r"Software\Microsoft\Windows\CurrentVersion\Uninstall\InkFold".to_owned(),
                r"Software\Classes".to_owned(),
            )
        } else if scope.len() == 32 && scope.bytes().all(|v| v.is_ascii_hexdigit()) {
            let root = format!(r"Software\InkFoldSetupChecks\{scope}");
            (
                format!(r"{root}\Publisher\InkFold"),
                format!(r"{root}\Uninstall\InkFold"),
                format!(r"{root}\Classes"),
            )
        } else {
            return Err(INVALID);
        };
        let this = Self {
            tx: reg(Transaction::new())?,
            product,
            apps,
            classes,
        };
        // Check the registry again inside the transaction. The user might
        // leave the wizard open for a long time while an older setup runs.
        let app = this.open(&this.apps, KEY_READ)?;
        let product = this.open(&this.product, KEY_READ)?;
        if let Some(dir) = old {
            let app = app.as_ref().ok_or(UNKNOWN)?;
            let stored = string(product.as_ref().ok_or(UNKNOWN)?, "")?;
            let command = format!("\"{}\\uninstall.exe\"", dir.display());
            if !same(Path::new(&stored), dir)
                || string(app, "Publisher")? != VENDOR
                || !string(app, "MainBinaryName")?.eq_ignore_ascii_case(EXE)
                || string(app, "UninstallString")?.to_lowercase() != command.to_lowercase()
            {
                return Err(UNKNOWN);
            }
        } else {
            if let Some(app) = app {
                if !empty(&app)? {
                    return Err(UNKNOWN);
                }
            }
            if let Some(product) = product {
                if !string(&product, "")?.is_empty() {
                    return Err(UNKNOWN);
                }
            }
        }
        Ok(this)
    }
    fn open(&self, path: &str, access: u32) -> Result<Option<RegKey>> {
        optional(HKCU.open_subkey_transacted_with_flags(path, &self.tx, access))
    }
    fn create(&self, path: &str) -> Result<RegKey> {
        Ok(reg(HKCU.create_subkey_transacted_with_flags(path, &self.tx, KEY_READ | KEY_WRITE))?.0)
    }
    fn trim(&self, path: &str) -> Result<()> {
        if let Some(key) = self.open(path, KEY_READ)? {
            if empty(&key)? {
                drop(key);
                reg(HKCU.delete_subkey_transacted(path, &self.tx))?;
            }
        }
        Ok(())
    }
    fn parents(&self, path: &str, add: bool, branches: &mut BTreeSet<String>) -> Result<()> {
        let mut parent = String::new();
        for component in path.split('\\') {
            if !parent.is_empty() {
                parent.push('\\')
            }
            parent.push_str(component);
            let key = format!(r"{}\{parent}", self.classes);
            if !branches.insert(key.clone()) || !add || self.open(&key, KEY_READ)?.is_some() {
                continue;
            }
            let (new, disposition) =
                reg(HKCU.create_subkey_transacted_with_flags(&key, &self.tx, KEY_WRITE))?;
            if matches!(disposition, REG_CREATED_NEW_KEY) {
                reg(new.set_value(MARK, &OWNER))?;
            }
        }
        Ok(())
    }
    fn explorer(&self, old: Option<&Path>, new: Option<&Path>) -> Result<()> {
        if old.is_none() && new.is_none() {
            return Ok(());
        }
        let mut branches = BTreeSet::new();
        let mut verbs = EXTENSIONS
            .iter()
            .map(|ext| {
                (
                    format!(r"SystemFileAssociations\.{ext}\shell"),
                    "Open",
                    r#""%1""#,
                )
            })
            .collect::<Vec<_>>();
        verbs.extend([
            (r"Directory\shell".into(), "Open", r#""%1""#),
            (r"Directory\shell".into(), "New", r#"--new-in "%1\.""#),
            (
                r"Directory\Background\shell".into(),
                "New",
                r#"--new-in "%V\.""#,
            ),
        ]);
        let icon = |dir: &Path| format!("\"{}\\{EXE}\",0", dir.display());
        for (branch, action, args) in verbs {
            let leaf = format!(r"{}\{branch}\InkFold.{action}", self.classes);
            let command = format!(r"{leaf}\command");
            let current = self.open(&leaf, KEY_READ)?;
            if let Some(ref key) = current {
                let stored = string(key, "Icon")?;
                let ours = string(key, "InkFoldOwner")? == OWNER
                    && old
                        .into_iter()
                        .chain(new)
                        .any(|d| stored.to_lowercase() == icon(d).to_lowercase());
                if !ours {
                    if new.is_some() {
                        return Err(CONFLICT);
                    }
                    continue;
                }
                let allowed = ["", "Icon", "MultiSelectModel", "InkFoldOwner"];
                for name in key.enum_values() {
                    if !allowed.contains(&reg(name)?.0.as_str()) {
                        return Err(CONFLICT);
                    }
                }
                for name in key.enum_keys() {
                    if !reg(name)?.eq_ignore_ascii_case("command") {
                        return Err(CONFLICT);
                    }
                }
                if let Some(cmd) = self.open(&command, KEY_READ)? {
                    let info = reg(cmd.query_info())?;
                    if info.sub_keys != 0
                        || info.values > 1
                        || (info.values == 1
                            && string(&cmd, "")?
                                != format!("{} {args}", stored.strip_suffix(",0").ok_or(CONFLICT)?))
                    {
                        return Err(CONFLICT);
                    }
                }
            } else if new.is_none() {
                continue;
            }
            drop(current);
            self.parents(&branch, new.is_some(), &mut branches)?;
            if let Some(dir) = new {
                let key = self.create(&leaf)?;
                let label = if action == "Open" {
                    "Open with &InkFold"
                } else {
                    "New &Markdown in InkFold..."
                };
                reg(key.set_value("", &label))?;
                reg(key.set_value("InkFoldOwner", &OWNER))?;
                reg(key.set_value("Icon", &icon(dir)))?;
                reg(key.set_value("MultiSelectModel", &"Single"))?;
                let line = format!("\"{}\\{EXE}\" {args}", dir.display());
                reg(self.create(&command)?.set_value("", &line))?;
            } else {
                optional(HKCU.delete_subkey_transacted(&command, &self.tx))?;
                reg(HKCU.delete_subkey_transacted(&leaf, &self.tx))?;
            }
        }
        if new.is_none() {
            // A child sorts after its parent. Leave pre-existing (even empty)
            // keys, user values and keys that other applications have adopted.
            for path in branches.into_iter().rev() {
                let Some(key) = self.open(&path, KEY_READ)? else {
                    continue;
                };
                if string(&key, MARK)? == OWNER {
                    drop(key);
                    let key = self.open(&path, KEY_WRITE)?.ok_or(REGISTRY)?;
                    reg(key.delete_value(MARK))?;
                    drop(key);
                    self.trim(&path)?;
                }
            }
        }
        Ok(())
    }
    pub fn install(&self, old: Option<&Path>, dir: &Path, menu: bool, kib: u32) -> Result<()> {
        let path = dir.to_str().ok_or(INVALID)?;
        let product = self.create(&self.product)?;
        let app = self.create(&self.apps)?;
        reg(product.set_value("", &path))?;
        for (key, value) in [
            ("MainBinaryName", EXE),
            ("Publisher", VENDOR),
            ("DisplayName", "InkFold"),
            ("DisplayVersion", env!("CARGO_PKG_VERSION")),
            ("InstallLocation", path),
            ("DisplayIcon", &format!("\"{path}\\{EXE}\"")),
            ("UninstallString", &format!("\"{path}\\uninstall.exe\"")),
        ] {
            reg(app.set_value(key, &value))?;
        }
        for (key, value) in [("EstimatedSize", kib), ("NoRepair", 1), ("NoModify", 1)] {
            reg(app.set_value(key, &value))?;
        }
        self.explorer(old, menu.then_some(dir))
    }
    pub fn remove(&self, old: &Path) -> Result<()> {
        self.explorer(Some(old), None)?;
        for (path, names) in [(&self.apps, APP_VALUES), (&self.product, &[""][..])] {
            let key = self.open(path, KEY_WRITE)?.ok_or(REGISTRY)?;
            clear_values(&key, names)?;
            drop(key);
            self.trim(path)?;
        }
        if let Some((parent, _)) = self.product.rsplit_once('\\') {
            self.trim(parent)?;
        }
        Ok(())
    }
    pub fn commit(self) -> Result<()> {
        reg(self.tx.commit())
    }
}
