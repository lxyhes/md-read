use serde::Deserialize;
use sqlx::SqlitePool;
use tauri_plugin_sql::{DbInstances, DbPool};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Replacement {
    id: String,
    path: String,
    title: String,
    source_hash: String,
    source: String,
    updated_at: i64,
    progress: Option<Progress>,
    annotations: Vec<Annotation>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    region_id: Option<String>,
    heading_id: Option<String>,
    scroll_percent: f64,
    reading_time: f64,
    updated_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Annotation {
    id: String,
    region_id: String,
    selected_text: String,
    color: String,
    note: String,
    created_at: i64,
}

#[tauri::command]
pub(crate) async fn change_document(
    databases: tauri::State<'_, DbInstances>,
    old_id: String,
    replacement: Option<Replacement>,
) -> Result<(), String> {
    let pool = {
        let instances = databases.0.read().await;
        let Some(DbPool::Sqlite(pool)) = instances.get("sqlite:moyue.db") else {
            return Err("文档数据库尚未连接".into());
        };
        pool.clone()
    };
    change(&pool, &old_id, replacement.as_ref())
        .await
        .map_err(|error| error.to_string())
}

async fn change(
    pool: &SqlitePool,
    old_id: &str,
    replacement: Option<&Replacement>,
) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    if let Some(doc) = replacement {
        sqlx::query("INSERT OR REPLACE INTO documents (id,path,title,source_hash,source,updated_at) VALUES (?,?,?,?,?,?)")
            .bind(&doc.id).bind(&doc.path).bind(&doc.title).bind(&doc.source_hash).bind(&doc.source).bind(doc.updated_at)
            .execute(&mut *tx).await?;
        if let Some(p) = &doc.progress {
            sqlx::query("INSERT OR REPLACE INTO progress (document_id,region_id,heading_id,scroll_percent,reading_time,updated_at) VALUES (?,?,?,?,?,?)")
                .bind(&doc.id).bind(&p.region_id).bind(&p.heading_id).bind(p.scroll_percent).bind(p.reading_time).bind(p.updated_at)
                .execute(&mut *tx).await?;
        } else {
            sqlx::query("UPDATE OR IGNORE progress SET document_id=? WHERE document_id=?")
                .bind(&doc.id)
                .bind(old_id)
                .execute(&mut *tx)
                .await?;
        }
        for a in &doc.annotations {
            sqlx::query("INSERT OR REPLACE INTO annotations (id,document_id,region_id,selected_text,color,note,created_at) VALUES (?,?,?,?,?,?,?)")
                .bind(&a.id).bind(&doc.id).bind(&a.region_id).bind(&a.selected_text).bind(&a.color).bind(&a.note).bind(a.created_at)
                .execute(&mut *tx).await?;
        }
        sqlx::query("UPDATE annotations SET document_id=? WHERE document_id=?")
            .bind(&doc.id)
            .bind(old_id)
            .execute(&mut *tx)
            .await?;
    }
    if replacement.is_none_or(|doc| doc.id != old_id) {
        for statement in [
            "DELETE FROM progress WHERE document_id=?",
            "DELETE FROM annotations WHERE document_id=?",
            "DELETE FROM knowledge_embeddings WHERE document_id=?",
            "DELETE FROM documents WHERE id=?",
        ] {
            sqlx::query(statement)
                .bind(old_id)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await
}

#[test]
fn failed_cleanup_rolls_back_all_tables() {
    tauri::async_runtime::block_on(async {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::raw_sql("CREATE TABLE documents(id TEXT PRIMARY KEY,path TEXT,title TEXT,source_hash TEXT,source TEXT,updated_at INTEGER);
            CREATE TABLE progress(document_id TEXT PRIMARY KEY,region_id TEXT,heading_id TEXT,scroll_percent REAL,reading_time INTEGER,updated_at INTEGER);
            CREATE TABLE annotations(id TEXT PRIMARY KEY,document_id TEXT,region_id TEXT,selected_text TEXT,color TEXT,note TEXT,created_at INTEGER);
            CREATE TABLE knowledge_embeddings(document_id TEXT); INSERT INTO documents(id) VALUES ('a');
            INSERT INTO progress(document_id) VALUES ('a'); INSERT INTO annotations(id,document_id) VALUES ('note','a'); INSERT INTO knowledge_embeddings VALUES ('a');
            CREATE TRIGGER fail BEFORE DELETE ON documents BEGIN SELECT RAISE(ABORT, 'injected failure'); END;")
            .execute(&pool).await.unwrap();
        let doc = Replacement {
            id: "b".into(),
            path: "b.md".into(),
            title: "B".into(),
            source_hash: "1".into(),
            source: "# B".into(),
            updated_at: 1,
            progress: Some(Progress {
                region_id: Some("updated-region".into()),
                heading_id: None,
                scroll_percent: 0.5,
                reading_time: 10.,
                updated_at: 2,
            }),
            annotations: vec![Annotation {
                id: "note".into(),
                region_id: "updated-region".into(),
                selected_text: "B".into(),
                color: "yellow".into(),
                note: "test".into(),
                created_at: 1,
            }],
        };
        assert!(change(&pool, "a", Some(&doc)).await.is_err());
        let counts = "SELECT (SELECT count(*) FROM documents) + (SELECT count(*) FROM progress WHERE document_id='a') + (SELECT count(*) FROM annotations WHERE document_id='a') + (SELECT count(*) FROM knowledge_embeddings)";
        assert_eq!(
            sqlx::query_scalar::<_, i64>(counts)
                .fetch_one(&pool)
                .await
                .unwrap(),
            4
        );
        sqlx::query("DROP TRIGGER fail")
            .execute(&pool)
            .await
            .unwrap();
        change(&pool, "a", Some(&doc)).await.unwrap();
        assert_eq!(
            sqlx::query_scalar::<_, String>("SELECT document_id FROM annotations")
                .fetch_one(&pool)
                .await
                .unwrap(),
            "b"
        );
        let linked = "SELECT count(*) FROM annotations JOIN progress USING(document_id,region_id) WHERE region_id='updated-region' AND scroll_percent=0.5";
        assert_eq!(
            sqlx::query_scalar::<_, i64>(linked)
                .fetch_one(&pool)
                .await
                .unwrap(),
            1
        );
        change(&pool, "b", None).await.unwrap();
        assert_eq!(
            sqlx::query_scalar::<_, i64>(linked)
                .fetch_one(&pool)
                .await
                .unwrap(),
            0
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>(counts)
                .fetch_one(&pool)
                .await
                .unwrap(),
            0
        );
    });
}
