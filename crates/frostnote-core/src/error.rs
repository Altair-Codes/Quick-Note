use thiserror::Error;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum CoreError {
    #[error("无效的文件名：{0}")]
    InvalidFileName(String),

    #[error("目标编码 {encoding} 无法无损表示文本中的部分字符（例如“{sample}”），请切换为 UTF-8 或另存副本")]
    UnrepresentableEncoding { encoding: String, sample: String },

    #[error("无法解析快捷扩展常用目录文件：{0}")]
    InvalidQuickExtPayload(String),

    #[error("无法确定系统文稿目录")]
    DocumentsDirUnavailable,
}
