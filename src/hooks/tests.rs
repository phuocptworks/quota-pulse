use super::*;
use std::os::unix::fs::{symlink, MetadataExt};

fn sandbox() -> (tempfile::TempDir, Paths) {
    let dir = tempfile::tempdir().unwrap();
    let mut paths = Paths::new(dir.path(), None, None);
    paths.helper = dir.path().join("agent-hook-v1");
    fs::write(&paths.helper, "").unwrap();
    for agent in Agent::ALL {
        fs::create_dir_all(paths.dir(agent)).unwrap();
    }
    (dir, paths)
}

fn read(paths: &Paths, agent: Agent) -> String {
    fs::read_to_string(paths.file(agent)).unwrap()
}

fn doc(paths: &Paths, agent: Agent) -> Value {
    serde_json::from_str(&read(paths, agent)).unwrap()
}

fn install_one(paths: &Paths, agent: Agent) -> Vec<Failure> {
    install(paths, &[agent])
}

/// File thật: nhiều nhóm, tiếng Việt, khóa không theo thứ tự chữ cái.
fn realistic(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => {
            r#"{
  "theme": "dark",
  "env": {
    "NOTE": "Ghi chú tiếng Việt: đừng đổi"
  },
  "permissions": {
    "allow": [
      "Bash(ls:*)"
    ],
    "deny": []
  },
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "echo \"xin chào\""
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "python3 ~/hooks/time_anchor.py",
            "timeout": 5
          }
        ]
      },
      {
        "matcher": "",
        "hooks": [
          {
            "type": "command",
            "command": "/bin/true"
          }
        ]
      }
    ]
  },
  "enabledPlugins": {}
}
"#
        }
        Agent::Codex => {
            r#"{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "python3 ~/hooks/nhắc_việc.py",
            "statusMessage": "Đang đọc"
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": []
      }
    ]
  }
}
"#
        }
        Agent::Antigravity => {
            r#"{
  "may-khac": {
    "SessionStart": [
      {
        "type": "command",
        "command": "python3 \"/home/a/đồng bộ.py\"",
        "timeout": 2
      }
    ]
  },
  "orca-status": {
    "PreInvocation": [
      {
        "type": "command",
        "command": "/bin/sh -c 'echo {}'",
        "timeout": 10
      }
    ]
  }
}
"#
        }
    }
}

#[test]
fn install_then_remove_restores_original_bytes() {
    for agent in Agent::ALL {
        for indent in ["  ", "    ", "\t"] {
            let (_dir, paths) = sandbox();
            let text: String = realistic(agent)
                .lines()
                .map(|line| {
                    let depth = (line.len() - line.trim_start().len()) / 2;
                    format!("{}{}\n", indent.repeat(depth), line.trim_start())
                })
                .collect();
            // Có và không có dòng trống cuối, cả CRLF.
            for text in [
                text.clone(),
                text.trim_end().to_owned(),
                text.replace('\n', "\r\n"),
            ] {
                fs::write(paths.file(agent), &text).unwrap();
                assert_eq!(install_one(&paths, agent), vec![]);
                let after = read(&paths, agent);
                assert_ne!(after, text);
                assert!(installed(&paths, agent));
                // Nội dung cũ còn nguyên thứ tự, mục của app nằm cuối.
                assert!(after.contains(indent));
                assert_eq!(after.ends_with('\n'), text.ends_with('\n'));
                assert_eq!(after.contains("\r\n"), text.contains("\r\n"));
                assert_eq!(remove(&paths), vec![]);
                assert_eq!(read(&paths, agent), text, "{agent:?} {indent:?}");
            }
        }
    }
}

#[test]
fn entry_shapes_and_append_only() {
    let (_dir, paths) = sandbox();
    for agent in Agent::ALL {
        fs::write(paths.file(agent), realistic(agent)).unwrap();
    }
    assert_eq!(install(&paths, &Agent::ALL), vec![]);
    let helper = paths.helper.to_string_lossy().into_owned();
    for agent in [Agent::Claude, Agent::Codex] {
        let now = doc(&paths, agent);
        let before: Value = serde_json::from_str(realistic(agent)).unwrap();
        let old = before["hooks"]["UserPromptSubmit"].as_array().unwrap();
        let new = now["hooks"]["UserPromptSubmit"].as_array().unwrap();
        assert_eq!(&new[..old.len()], &old[..]);
        assert_eq!(
            new[old.len()],
            json!({"hooks":[{"type":"command","command":command(&helper, agent),"timeout":5}]})
        );
        assert_eq!(new.len(), old.len() + 1);
    }
    assert_eq!(
        doc(&paths, Agent::Antigravity)["quota-pulse"],
        json!({"PreInvocation":[{"type":"command",
            "command":command(&helper, Agent::Antigravity),"timeout":5}]})
    );
    let keys: Vec<_> = doc(&paths, Agent::Antigravity)
        .as_object()
        .unwrap()
        .keys()
        .cloned()
        .collect();
    assert_eq!(keys, ["may-khac", "orca-status", "quota-pulse"]);
}

#[test]
fn install_is_idempotent_and_updates_in_place() {
    for agent in Agent::ALL {
        let (_dir, paths) = sandbox();
        fs::write(paths.file(agent), realistic(agent)).unwrap();
        install_one(&paths, agent);
        let first = read(&paths, agent);
        let inode = fs::metadata(paths.file(agent)).unwrap().ino();
        assert_eq!(install_one(&paths, agent), vec![]);
        assert_eq!(read(&paths, agent), first);
        assert_eq!(fs::metadata(paths.file(agent)).unwrap().ino(), inode);

        // Bản cũ có hai mục: còn đúng một mục đã cập nhật, đúng vị trí mục đầu.
        let old = handler("if true; then /old/agent-hook-v1 --hook x; fi");
        let mut value = doc(&paths, agent);
        match agent {
            Agent::Antigravity => {
                value["quota-pulse"]["PreInvocation"] =
                    json!([old.clone(), handler("keep"), old.clone()]);
            }
            _ => {
                let list = value["hooks"]["UserPromptSubmit"].as_array_mut().unwrap();
                let at = list.len() - 1;
                list[at] = json!({"hooks":[old.clone()]});
                list.push(json!({"hooks":[old.clone()]}));
            }
        }
        fs::write(paths.file(agent), serde_json::to_string_pretty(&value).unwrap()).unwrap();
        assert_eq!(install_one(&paths, agent), vec![]);
        let after = read(&paths, agent);
        assert_eq!(after.matches(MARK).count(), 1, "{after}");
        assert!(!after.contains("/old/"));
        if agent == Agent::Antigravity {
            assert_eq!(
                doc(&paths, agent)["quota-pulse"]["PreInvocation"][1],
                handler("keep")
            );
        }
    }
}

#[test]
fn entry_inside_another_group_keeps_other_hooks() {
    for agent in [Agent::Claude, Agent::Codex] {
        let (_dir, paths) = sandbox();
        let mine = command("/x/agent-hook-v1", agent);
        let value = json!({"hooks":{"UserPromptSubmit":[
            {"matcher":"m","hooks":[{"type":"command","command":"first"},handler(&mine)]},
        ]}});
        fs::write(paths.file(agent), serde_json::to_string_pretty(&value).unwrap()).unwrap();
        assert!(installed(&paths, agent));
        assert_eq!(remove(&paths), vec![]);
        assert_eq!(
            doc(&paths, agent),
            json!({"hooks":{"UserPromptSubmit":[
                {"matcher":"m","hooks":[{"type":"command","command":"first"}]},
            ]}})
        );
    }
    let (_dir, paths) = sandbox();
    let mine = command("/x/agent-hook-v1", Agent::Antigravity);
    let value = json!({"mine-too":{"enabled":true,"PreInvocation":[handler("other"),handler(&mine)]}});
    fs::write(
        paths.file(Agent::Antigravity),
        serde_json::to_string_pretty(&value).unwrap(),
    )
    .unwrap();
    assert_eq!(remove(&paths), vec![]);
    assert_eq!(
        doc(&paths, Agent::Antigravity),
        json!({"mine-too":{"enabled":true,"PreInvocation":[handler("other")]}})
    );
}

#[test]
fn codex_keeps_positions_of_groups_added_after_ours() {
    let (_dir, paths) = sandbox();
    for agent in [Agent::Claude, Agent::Codex] {
        fs::write(paths.file(agent), "{\n  \"hooks\": {}\n}\n").unwrap();
        install_one(&paths, agent);
        let mut value = doc(&paths, agent);
        let later = json!({"hooks":[{"type":"command","command":"later"}]});
        value["hooks"]["UserPromptSubmit"]
            .as_array_mut()
            .unwrap()
            .push(later.clone());
        fs::write(paths.file(agent), serde_json::to_string_pretty(&value).unwrap()).unwrap();
        assert_eq!(remove(&paths), vec![]);
        let list = doc(&paths, agent)["hooks"]["UserPromptSubmit"].clone();
        if agent == Agent::Codex {
            // Codex tin theo chỉ số nhóm: giữ nhóm rỗng để hook phía sau không đổi chỗ.
            assert_eq!(list, json!([{"hooks":[]}, later]));
        } else {
            assert_eq!(list, json!([later]));
        }
    }
}

#[test]
fn invalid_files_stay_untouched_and_do_not_stop_others() {
    let wrong = |agent: Agent| -> Vec<&'static str> {
        match agent {
            Agent::Antigravity => vec![
                "{ // ghi chú\n}",
                "",
                "[]",
                "{\"quota-pulse\": 5}",
                "{\"quota-pulse\": {\"PreInvocation\": {}}}",
            ],
            _ => vec![
                "{ \"hooks\": ",
                "",
                "[]",
                "{\"hooks\": []}",
                "{\"hooks\": null}",
                "{\"hooks\": {\"UserPromptSubmit\": {}}}",
            ],
        }
    };
    for agent in Agent::ALL {
        for text in wrong(agent) {
            let (_dir, paths) = sandbox();
            fs::write(paths.file(agent), text).unwrap();
            let failed = install(&paths, &Agent::ALL);
            assert_eq!(failed.len(), 1, "{agent:?} {text:?}");
            assert_eq!(failed[0].agent, agent.id());
            assert_eq!(failed[0].reason, Reason::Invalid);
            assert_eq!(read(&paths, agent), text);
            assert!(Agent::ALL
                .iter()
                .filter(|a| **a != agent)
                .all(|a| installed(&paths, *a)));
            // Gỡ: file hỏng không có mục của app thì bỏ qua, không báo lỗi.
            assert_eq!(remove(&paths), vec![]);
            assert_eq!(read(&paths, agent), text);
        }
    }
    // File hỏng nhưng có lệnh của app: báo lỗi và giữ nguyên.
    let (_dir, paths) = sandbox();
    let text = "{ \"x\": \"agent-hook-v1 --hook claude\",";
    fs::write(paths.file(Agent::Claude), text).unwrap();
    assert_eq!(remove(&paths)[0].reason, Reason::Invalid);
    assert_eq!(read(&paths, Agent::Claude), text);
}

#[test]
fn symlink_and_mode_are_kept_and_original_is_backed_up() {
    let (dir, paths) = sandbox();
    let real = dir.path().join("dotfiles/claude.json");
    fs::create_dir(real.parent().unwrap()).unwrap();
    fs::write(&real, realistic(Agent::Claude)).unwrap();
    fs::set_permissions(&real, fs::Permissions::from_mode(0o640)).unwrap();
    let link = paths.file(Agent::Claude);
    symlink(&real, &link).unwrap();
    assert_eq!(install_one(&paths, Agent::Claude), vec![]);
    assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
    assert!(fs::read_to_string(&real).unwrap().contains(MARK));
    assert_eq!(fs::metadata(&real).unwrap().mode() & 0o777, 0o640);

    let backup = paths.backups.join("claude-settings.json");
    assert_eq!(fs::read_to_string(&backup).unwrap(), realistic(Agent::Claude));
    assert_eq!(fs::metadata(&backup).unwrap().mode() & 0o777, 0o600);
    assert_eq!(fs::metadata(&paths.backups).unwrap().mode() & 0o777, 0o700);

    let installed_bytes = fs::read(&real).unwrap();
    assert_eq!(remove(&paths), vec![]);
    assert_eq!(fs::read_to_string(&real).unwrap(), realistic(Agent::Claude));
    assert_eq!(fs::read(&backup).unwrap(), installed_bytes);
    assert_eq!(fs::read_dir(&paths.backups).unwrap().count(), 1);
    // Không để lại file tạm.
    assert_eq!(fs::read_dir(real.parent().unwrap()).unwrap().count(), 1);

    // Symlink trỏ vào chỗ không có: báo lỗi, không thay link bằng file thường.
    fs::remove_file(&real).unwrap();
    assert_eq!(install_one(&paths, Agent::Claude)[0].reason, Reason::Write);
    assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
}

#[test]
fn missing_file_is_created_private_and_removed_again() {
    let (_dir, paths) = sandbox();
    assert_eq!(install(&paths, &Agent::ALL), vec![]);
    for agent in Agent::ALL {
        let file = paths.file(agent);
        assert_eq!(fs::metadata(&file).unwrap().mode() & 0o777, 0o600);
        assert!(read(&paths, agent).starts_with("{\n  \""));
        assert!(read(&paths, agent).ends_with("}\n"));
    }
    assert!(!paths.backups.exists(), "file mới không có gì để sao lưu");
    assert_eq!(remove(&paths), vec![]);
    for agent in Agent::ALL {
        assert!(!paths.file(agent).exists());
        assert_eq!(fs::read_dir(paths.dir(agent)).unwrap().count(), 0);
    }
    // Agent không có thư mục thì không tạo gì.
    fs::remove_dir(paths.dir(Agent::Codex)).unwrap();
    assert_eq!(install(&paths, &Agent::ALL), vec![]);
    assert!(!paths.dir(Agent::Codex).exists());
}

#[test]
fn concurrent_change_is_retried_then_reported() {
    let (_dir, paths) = sandbox();
    let file = paths.file(Agent::Claude);
    let line = command("/x/agent-hook-v1", Agent::Claude);
    // Đổi một lần: làm lại trên nội dung mới, không mất thay đổi kia.
    for start in [Some("{\n  \"a\": 1\n}\n"), None] {
        let _ = fs::remove_file(&file);
        if let Some(text) = start {
            fs::write(&file, text).unwrap();
        }
        let mut calls = 0;
        edit(&paths, Agent::Claude, Op::Install(&line), &mut || {
            calls += 1;
            if calls == 1 {
                fs::write(&file, "{\n  \"b\": 2\n}\n").unwrap();
            }
        })
        .unwrap();
        assert_eq!(calls, 2);
        assert_eq!(doc(&paths, Agent::Claude)["b"], 2);
        assert!(installed(&paths, Agent::Claude));
    }
    // Đổi liên tục: bỏ cuộc, giữ nội dung của chương trình kia.
    fs::write(&file, "{}").unwrap();
    let mut n = 0;
    let result = edit(&paths, Agent::Claude, Op::Install(&line), &mut || {
        n += 1;
        fs::write(&file, format!("{{\"n\": {n}}}")).unwrap();
    });
    assert_eq!(result, Err(Reason::Changed));
    assert_eq!(read(&paths, Agent::Claude), "{\"n\": 3}");
    assert_eq!(fs::read_dir(paths.dir(Agent::Claude)).unwrap().count(), 1);
}

#[test]
fn failed_backup_blocks_the_write() {
    let (dir, mut paths) = sandbox();
    let blocker = dir.path().join("file");
    fs::write(&blocker, "").unwrap();
    paths.backups = blocker.join("hook-backups");
    for agent in Agent::ALL {
        fs::write(paths.file(agent), realistic(agent)).unwrap();
    }
    let failed = install(&paths, &Agent::ALL);
    assert_eq!(failed.len(), 3);
    assert!(failed.iter().all(|f| f.reason == Reason::Write));
    for agent in Agent::ALL {
        assert_eq!(read(&paths, agent), realistic(agent));
    }
}

#[test]
fn unwritable_folder_is_reported() {
    let (_dir, paths) = sandbox();
    let codex = paths.dir(Agent::Codex);
    fs::set_permissions(&codex, fs::Permissions::from_mode(0o500)).unwrap();
    let failed = install(&paths, &Agent::ALL);
    fs::set_permissions(&codex, fs::Permissions::from_mode(0o700)).unwrap();
    assert_eq!(failed.len(), 1);
    assert_eq!((failed[0].agent, failed[0].reason), ("codex", Reason::Write));
}

#[test]
fn minified_file_stays_minified_and_disabled_block_is_off() {
    let (_dir, paths) = sandbox();
    let text = r#"{"other":{"PreInvocation":[]},"z":1}"#;
    fs::write(paths.file(Agent::Antigravity), text).unwrap();
    install_one(&paths, Agent::Antigravity);
    assert!(!read(&paths, Agent::Antigravity).contains('\n'));
    remove(&paths);
    assert_eq!(read(&paths, Agent::Antigravity), text);

    install_one(&paths, Agent::Antigravity);
    let mut value = doc(&paths, Agent::Antigravity);
    value["quota-pulse"]["enabled"] = json!(false);
    fs::write(paths.file(Agent::Antigravity), value.to_string()).unwrap();
    assert!(!installed(&paths, Agent::Antigravity));
    install_one(&paths, Agent::Antigravity);
    assert!(installed(&paths, Agent::Antigravity));
}

#[test]
fn folders_follow_environment_overrides() {
    let home = Path::new("/h");
    let paths = Paths::new(home, Some(OsStr::new("/c")), Some(OsStr::new("")));
    assert_eq!(paths.file(Agent::Claude), Path::new("/c/settings.json"));
    assert_eq!(paths.file(Agent::Codex), Path::new("/h/.codex/hooks.json"));
    assert_eq!(
        paths.file(Agent::Antigravity),
        Path::new("/h/.gemini/config/hooks.json")
    );
    assert_eq!(paths.short(&paths.file(Agent::Claude)), "/c/settings.json");
    assert_eq!(paths.helper, Path::new(HELPER));
}
