use std::ffi::{OsStr, OsString};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// 開発中に `~/.claude.json` の代わりに読み書きするファイルを指す環境変数。
pub const CLAUDE_JSON_ENV: &str = "MCP_CONFIGURE_CLAUDE_JSON";

/// 開発中に Claude Desktop の設定ファイルの代わりに読み書きするファイルを指す環境変数。
pub const DESKTOP_CONFIG_ENV: &str = "MCP_CONFIGURE_DESKTOP_CONFIG";

/// Claude Desktop の設定ファイルの名前。OS の設定フォルダーの `Claude` の下にある。
pub const DESKTOP_CONFIG_NAME: &str = "claude_desktop_config.json";

/// Claude Desktop の設定ファイルのパス。config_dir は OS の設定フォルダー
/// （macOS は `~/Library/Application Support`、Windows は `%APPDATA%`、Linux は `~/.config`）。
pub fn desktop_config_path(config_dir: &Path) -> PathBuf {
    config_dir.join("Claude").join(DESKTOP_CONFIG_NAME)
}

/// 差し替え中に読み書きする Claude Desktop の設定ファイル。`MCP_CONFIGURE_DESKTOP_CONFIG` があればそれ、
/// 無ければ差し替えた `~/.claude.json` と同じフォルダーの `claude_desktop_config.json`（本物を書き換えないため）。
pub fn desktop_config_override(value: Option<OsString>, claude_json: &Path) -> PathBuf {
    claude_json_override(value).unwrap_or_else(|| claude_json.with_file_name(DESKTOP_CONFIG_NAME))
}

/// `MCP_CONFIGURE_CLAUDE_JSON` の値を、読み書きするパスにする。空なら差し替えない。
/// fs プラグインはリンクを解いた実体のパスで許可を判定するので、実在するファイルは実体のパスにする
/// （macOS の /tmp は /private/tmp へのリンク）。
pub fn claude_json_override(value: Option<OsString>) -> Option<PathBuf> {
    let path = PathBuf::from(value.filter(|v| !v.is_empty())?);
    Some(fs::canonicalize(&path).unwrap_or(path))
}

/// 差し替え中に使うデータフォルダー。退避先やバックアップが本物の `~/.claude.json` 用と混ざらないよう、
/// 本物のデータフォルダーの下の `dev` にする。
pub fn override_app_data_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("dev")
}

/// 書いてよいのは、起動時に決めた `~/.claude.json` と Claude Desktop の設定ファイル（fixed）と、
/// 絶対パスで指定した `.mcp.json` だけ。
pub fn check_writable(path: &Path, fixed: &[&Path]) -> Result<(), String> {
    if path.components().any(|c| c == Component::ParentDir) {
        return Err(format!("パスに .. を含められません: {}", path.display()));
    }
    let is_mcp_json = path.is_absolute() && path.file_name() == Some(OsStr::new(".mcp.json"));
    if fixed.contains(&path) || is_mcp_json {
        Ok(())
    } else {
        Err(format!("このパスには書き込めません: {}", path.display()))
    }
}

/// 同じディレクトリの一時ファイルに書いて rename で置き換える（S-4）。
/// 置き換える前のファイルの権限を引き継ぐ。シンボリックリンクはリンクのまま、リンク先を書き換える。
pub fn atomic_write(path: &Path, contents: &[u8]) -> io::Result<()> {
    let target = match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => fs::canonicalize(path)?,
        _ => path.to_path_buf(),
    };
    let name = target
        .file_name()
        .ok_or_else(|| io::Error::other("ファイル名がありません"))?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let pid = std::process::id();
    let tmp = target.with_file_name(format!(".{}.{pid}.{nanos}.tmp", name.display()));

    let result = write_then_rename(&tmp, &target, contents);
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

fn write_then_rename(tmp: &Path, target: &Path, contents: &[u8]) -> io::Result<()> {
    let permissions = fs::metadata(target).ok().map(|meta| meta.permissions());
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    if permissions.is_some() {
        // 元の権限を移すまで、ほかのユーザーに中身（トークンなど）を読ませない
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    }
    let mut file = options.open(tmp)?;
    file.write_all(contents)?;
    if let Some(permissions) = permissions {
        file.set_permissions(permissions)?;
    }
    file.sync_all()?;
    drop(file);

    fs::rename(tmp, target)?;
    if let Some(dir) = target.parent()
        && let Ok(dir) = File::open(dir)
    {
        let _ = dir.sync_all();
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::{PermissionsExt, symlink};

    #[test]
    fn override_app_data_dir_is_separate_from_the_real_one() {
        let real = Path::new("/Users/alice/Library/Application Support/dev.local.mcp-configure");
        let dev = override_app_data_dir(real);
        assert_ne!(dev, real);
        assert!(!real.join("disabled.json").starts_with(&dev));
        assert_eq!(dev, real.join("dev"));
    }

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "mcp-configure-{name}-{}-{nanos}",
                std::process::id()
            ));
            fs::create_dir(&dir).unwrap();
            TempDir(dir)
        }

        fn path(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }

        fn entries(&self) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(&self.0)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o755));
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn keeps_the_permissions_of_the_replaced_file() {
        for original in [0o600, 0o640] {
            let dir = TempDir::new("mode");
            let path = dir.path(".claude.json");
            fs::write(&path, "{}").unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(original)).unwrap();

            atomic_write(&path, b"{\"a\": 1}").unwrap();

            assert_eq!(mode(&path), original);
            assert_eq!(fs::read_to_string(&path).unwrap(), "{\"a\": 1}");
        }
    }

    #[test]
    fn replaces_the_contents_exactly() {
        let dir = TempDir::new("contents");
        let path = dir.path(".mcp.json");
        fs::write(&path, "{\n  \"mcpServers\": {\n    \"long\": {}\n  }\n}\n").unwrap();
        let contents = "{\n  \"mcpServers\": {}\n}\n";

        atomic_write(&path, contents.as_bytes()).unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), contents);
        assert_eq!(dir.entries(), [".mcp.json"]);
    }

    #[test]
    fn creates_the_file_when_it_does_not_exist() {
        let dir = TempDir::new("create");
        let path = dir.path(".mcp.json");

        atomic_write(&path, b"{\"mcpServers\": {}}\n").unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"mcpServers\": {}}\n");
        assert_eq!(dir.entries(), [".mcp.json"]);
    }

    #[test]
    fn keeps_a_symlink_and_writes_to_its_target() {
        let dir = TempDir::new("symlink");
        let real = dir.path("dotfiles-claude.json");
        let link = dir.path(".claude.json");
        fs::write(&real, "{}").unwrap();
        fs::set_permissions(&real, fs::Permissions::from_mode(0o600)).unwrap();
        symlink("dotfiles-claude.json", &link).unwrap();

        atomic_write(&link, b"{\"a\": 1}").unwrap();

        assert!(
            fs::symlink_metadata(&link)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(
            fs::read_link(&link).unwrap(),
            Path::new("dotfiles-claude.json")
        );
        assert_eq!(fs::read_to_string(&real).unwrap(), "{\"a\": 1}");
        assert_eq!(mode(&real), 0o600);
        assert_eq!(dir.entries(), [".claude.json", "dotfiles-claude.json"]);
    }

    #[test]
    fn leaves_no_temporary_file_when_the_rename_fails() {
        let dir = TempDir::new("rename-fails");
        let path = dir.path(".mcp.json");
        fs::create_dir(&path).unwrap();

        assert!(atomic_write(&path, b"{}").is_err());

        assert!(path.is_dir());
        assert_eq!(dir.entries(), [".mcp.json"]);
    }

    #[test]
    fn leaves_the_file_untouched_when_the_directory_is_not_writable() {
        let dir = TempDir::new("read-only");
        let path = dir.path(".mcp.json");
        fs::write(&path, "old").unwrap();
        fs::set_permissions(&dir.0, fs::Permissions::from_mode(0o555)).unwrap();

        assert!(atomic_write(&path, b"new").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "old");
        assert_eq!(dir.entries(), [".mcp.json"]);
    }

    #[test]
    fn allows_only_the_fixed_files_and_absolute_mcp_json_paths() {
        let claude_json = Path::new("/tmp/copy/claude.json");
        let desktop = Path::new("/tmp/copy/claude_desktop_config.json");
        let allowed = |path: &str| check_writable(Path::new(path), &[claude_json, desktop]).is_ok();

        assert!(allowed("/tmp/copy/claude.json"));
        assert!(allowed("/tmp/copy/claude_desktop_config.json"));
        assert!(!allowed("/Users/alice/Library/Application Support/Claude/claude_desktop_config.json"));
        assert!(allowed("/Users/alice/dev/my-app/.mcp.json"));

        assert!(!allowed("/tmp/x/other.json"));
        assert!(!allowed("/Users/alice/.claude.json"));
        assert!(!allowed("/Users/alice/dev/my-app/mcp.json"));
        assert!(!allowed("dev/my-app/.mcp.json"));
        assert!(!allowed("/Users/alice/dev/../.mcp.json"));
        assert!(!allowed("/tmp/copy/../copy/claude.json"));
    }

    #[test]
    fn desktop_config_is_in_the_claude_folder_of_the_config_dir() {
        assert_eq!(
            desktop_config_path(Path::new("/Users/alice/Library/Application Support")),
            Path::new("/Users/alice/Library/Application Support/Claude/claude_desktop_config.json")
        );
    }

    #[test]
    fn desktop_override_defaults_to_a_sibling_of_the_claude_json_override() {
        let claude_json = Path::new("/nonexistent/copy/claude.json");
        assert_eq!(
            desktop_config_override(None, claude_json),
            Path::new("/nonexistent/copy/claude_desktop_config.json")
        );
        assert_eq!(
            desktop_config_override(Some("/nonexistent/other/desktop.json".into()), claude_json),
            Path::new("/nonexistent/other/desktop.json")
        );
    }

    #[test]
    fn overrides_only_when_the_variable_is_set_and_not_empty() {
        assert_eq!(claude_json_override(None), None);
        assert_eq!(claude_json_override(Some(OsString::new())), None);
    }

    #[test]
    fn resolves_the_override_to_the_real_path() {
        let dir = TempDir::new("override");
        fs::create_dir(dir.path("real")).unwrap();
        fs::write(dir.path("real/claude.json"), "{}").unwrap();
        symlink("real", dir.path("link")).unwrap();

        let resolved = claude_json_override(Some(dir.path("link/claude.json").into()));

        let real_dir = fs::canonicalize(&dir.0).unwrap();
        assert_eq!(resolved, Some(real_dir.join("real/claude.json")));
    }

    #[test]
    fn keeps_an_override_that_does_not_exist_as_given() {
        let missing = PathBuf::from("/nonexistent/mcp-configure/claude.json");

        assert_eq!(
            claude_json_override(Some(missing.clone().into())),
            Some(missing)
        );
    }
}
