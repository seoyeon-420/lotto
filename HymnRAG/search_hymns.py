
import json
import sys
import subprocess
import numpy as np
import os

from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo

from sentence_transformers import SentenceTransformer


# =====================================
# 1. 미사 순서별 검색 항목 설정
# =====================================

SEARCH_CONFIG = {
    "입당": {
        "celebration": 0.6,
        "입당송": 0.2,
        "오늘 전례": 0.2
    },
    "봉헌": {
        "본기도": 0.1,
        "제1독서": 0.6,
        "제2독서": 0.3
    },
    "성체": {
        "영성체송": 0.3,
        "복음": 0.7
    },
    "파견": {
        "celebration": 0.5,
        "오늘 전례": 0.3,
        "복음": 0.2
    }
}

# 웹페이지에서 전달받은 사용자 설정
user_config = os.environ.get("HYMN_SEARCH_CONFIG")

if user_config:
    SEARCH_CONFIG = json.loads(user_config)

TOP_K = 5

ROOT = Path(__file__).resolve().parent


# =====================================
# 2. 매일미사 가져오기
# =====================================

date = (
    sys.argv[1]
    if len(sys.argv) > 1
    else datetime.now(
        ZoneInfo("Asia/Seoul")
    ).strftime("%Y%m%d")
)

datetime.strptime(date, "%Y%m%d")

subprocess.run(
    [sys.executable, str(ROOT / "readmisa.py"), date],
    cwd=str(ROOT),
    check=True
)

raw_path = ROOT / "data" / date / "raw.json"

missa = json.loads(
    raw_path.read_text(encoding="utf-8")
)

sections = missa["sections"]


# =====================================
# 3. BGE-M3 임베딩 모델 불러오기
# =====================================

embedding_dir = ROOT / "embeddings"

model_info = json.loads(
    (embedding_dir / "model_info.json").read_text(
        encoding="utf-8"
    )
)

MODEL_NAME = "BAAI/bge-m3"

if model_info.get("model") != MODEL_NAME:
    raise ValueError(
        "성가 임베딩 모델과 검색 모델이 일치하지 않습니다. "
        "python embed_hymns.py를 실행해 "
        "BGE-M3 임베딩을 다시 생성해 주세요."
    )

# BGE-M3 모델 실행
model = SentenceTransformer(MODEL_NAME)

# 성가 임베딩 불러오기
hymn_vectors = np.load(
    embedding_dir / "hymn_vectors.npy"
).astype(np.float32)

hymns = json.loads(
    (embedding_dir / "hymn_metadata.json").read_text(
        encoding="utf-8"
    )
)

if hymn_vectors.ndim != 2:
    raise ValueError("성가 벡터는 2차원 배열이어야 합니다.")

if len(hymn_vectors) != len(hymns):
    raise ValueError(
        "성가 벡터와 메타데이터 개수가 다릅니다."
    )

if hymn_vectors.shape[1] != 1024:
    raise ValueError(
        "성가 벡터 차원이 BGE-M3 모델과 일치하지 않습니다. "
        "embed_hymns.py를 다시 실행해 주세요."
    )

if model_info.get("dimension") != 1024:
    raise ValueError(
        "model_info.json의 벡터 차원이 "
        "BGE-M3와 일치하지 않습니다."
    )

# 코사인 유사도 계산을 위한 정규화
hymn_norms = np.linalg.norm(
    hymn_vectors,
    axis=1,
    keepdims=True
)

hymn_vectors = hymn_vectors / np.maximum(
    hymn_norms, 1e-12
)


# =====================================
# 4. 전례문 임베딩 함수
# =====================================

def encode_query(text):
    """
    BGE-M3 모델로 전례문을 벡터로 변환한다.
    """

    vector = model.encode(
        text,
        normalize_embeddings=True,
        convert_to_numpy=True
    )

    vector = np.asarray(
        vector,
        dtype=np.float32
    )

    norm = np.linalg.norm(vector)

    if norm == 0:
        raise ValueError(
            "전례문 임베딩 벡터 생성에 실패했습니다."
        )

    return vector / norm


# =====================================
# 5. 미사 순서별 성가 검색 함수
# =====================================

def search_hymns(position, config):

    CATEGORY_MAP = {
        "입당": "입당",
        "봉헌": "봉헌",
        "성체": "성체",
        "파견": "파견"
    }

    CATEGORY_BONUS = 0.04
    SEASON_BONUS = 0.08
    MARTYR_BONUS = 0.05
    BIBLE_PENALTY = 0.03
    MARY_BONUS = 0.03

    is_may = date[4:6] == "05"

    SEASONS = [
        "부활", "대림", "사순",
        "위령", "성령", "성심"
    ]

    # 추천 순위 계산에 사용할 벡터
    vectors = []
    weights = []
    used_sections = []

    # NEW: 각 전례문의 독립 벡터 저장
    section_vectors = {}

    # NEW: 선택했지만 실제 텍스트가 없는 항목 기록
    missing_sections = []

    if not config:
        raise ValueError(
            f"{position}: 참고할 전례문이 선택되지 않았습니다."
        )

    if any(
        isinstance(w, bool)
        or not isinstance(w, (int, float))
        or not np.isfinite(w)
        or w < 0
        for w in config.values()
    ):
        raise ValueError(
            f"{position}: 가중치는 0 이상의 "
            "유한한 숫자여야 합니다."
        )

    if sum(config.values()) <= 0:
        raise ValueError(
            f"{position}: 가중치 합계가 0보다 커야 합니다."
        )

    # =====================================
    # 5-1. 선택한 전례문을 각각 임베딩
    # =====================================

    for section, weight in config.items():

        if section == "celebration":
            text = missa.get("celebration", "")
        else:
            text = sections.get(section, "")

        text = str(text or "").strip()

        if not text:
            missing_sections.append(section)
            continue

        # NEW: 가중치와 관계없이 개별 임베딩 생성
        vector = encode_query(text)
        section_vectors[section] = vector

        # 기존 추천 순위에는 양수 가중치만 반영
        if weight > 0:
            vectors.append(vector)
            weights.append(weight)
            used_sections.append(section)

    if not vectors:
        return {
            "position": position,
            "used_sections": [],
            "analyzed_sections": list(
                section_vectors.keys()
            ),
            "missing_sections": missing_sections,
            "recommendations": []
        }

    # =====================================
    # 5-2. 기존 가중 평균 검색 벡터
    # =====================================

    query_vector = np.average(
        np.array(vectors, dtype=np.float32),
        axis=0,
        weights=weights
    ).astype(np.float32)

    norm = np.linalg.norm(query_vector)

    if norm == 0:
        raise ValueError("검색 벡터 생성 실패")

    query_vector = query_vector / norm

    # 기존 방식: 전체 성가와 코사인 유사도
    similarity_scores = hymn_vectors @ query_vector

    # =====================================
    # 5-3. 전례 시기 확인
    # =====================================

    celebration = missa.get("celebration", "")

    matched_seasons = [
        season for season in SEASONS
        if season in celebration
    ]

    is_martyr = "순교" in celebration

    # =====================================
    # 5-4. 기존 카테고리 가점 계산
    # =====================================

    target_category = CATEGORY_MAP[position]

    final_scores = similarity_scores.copy()
    bonus_details = []

    for i, hymn in enumerate(hymns):

        category = hymn.get("category", "")

        if isinstance(category, str):
            categories = [category.strip()]

        elif isinstance(category, list):
            categories = [
                str(c).strip()
                for c in category
            ]

        else:
            categories = []

        category_bonus = (
            CATEGORY_BONUS
            if target_category in categories
            else 0.0
        )

        season_bonus = 0.0

        if position in ("입당", "파견"):
            season_bonus = SEASON_BONUS * sum(
                season in categories
                for season in matched_seasons
            )

        martyr_bonus = 0.0

        if is_martyr and position in ("입당", "파견"):
            martyr_bonus = MARTYR_BONUS * sum(
                cat in categories
                for cat in ("성인", "위령")
            )

        bible_penalty = (
            -BIBLE_PENALTY
            if "성서" in categories
            else 0.0
        )

        mary_bonus = 0.0

        if position in ("입당", "파견"):
            if is_may and "성모" in categories:
                mary_bonus = MARY_BONUS

        total_adjustment = (
            category_bonus
            + season_bonus
            + martyr_bonus
            + bible_penalty
            + mary_bonus
        )

        final_scores[i] += total_adjustment

        bonus_details.append({
            "category_bonus": category_bonus,
            "season_bonus": season_bonus,
            "martyr_bonus": martyr_bonus,
            "bible_penalty": bible_penalty,
            "mary_bonus": mary_bonus
        })

    # =====================================
    # 5-5. 기존 최종 추천 순위 계산
    # =====================================

    top_indices = np.argsort(
        final_scores
    )[::-1][:TOP_K]

    recommendations = []

    for idx in top_indices:

        idx = int(idx)

        hymn = hymns[idx]
        bonuses = bonus_details[idx]

        # =====================================
        # NEW: 전례문별 독립 의미 유사도
        # =====================================

        section_similarity = {}

        for section, vector in section_vectors.items():

            # 가중치를 사용하지 않고
            # 전례문과 해당 성가를 직접 비교
            cosine = float(
                hymn_vectors[idx] @ vector
            )

            # 부동소수점 오차 방지
            cosine = float(
                np.clip(cosine, -1.0, 1.0)
            )

            section_similarity[section] = {
                "cosine_similarity": round(
                    cosine, 4
                ),
                "display_score": round(
                    cosine * 100, 1
                )
            }

        # =====================================
        # 기존 결과 + 새 분석 결과 저장
        # =====================================

        recommendations.append({
            "hymn_id": hymn["hymn_id"],
            "title": hymn["title"],
            "category": hymn["category"],

            "similarity": round(
                float(similarity_scores[idx]), 4
            ),

            "category_bonus":
                bonuses["category_bonus"],

            "season_bonus":
                bonuses["season_bonus"],

            "martyr_bonus":
                bonuses["martyr_bonus"],

            "bible_penalty":
                bonuses["bible_penalty"],

            "mary_bonus":
                bonuses["mary_bonus"],

            "final_score": round(
                float(final_scores[idx]), 4
            ),

            # NEW: 전례문별 유사도 결과
            "section_similarity": section_similarity
        })

    # =====================================
    # 5-6. 결과 반환
    # =====================================

    return {
        "position": position,
        "celebration": celebration,
        "matched_seasons": matched_seasons,
        "is_martyr": is_martyr,
        "used_sections": used_sections,

        # NEW: 개별 유사도를 분석한 전례문
        "analyzed_sections": list(
            section_vectors.keys()
        ),

        # NEW: 전례문 데이터 누락 확인
        "missing_sections": missing_sections,

        "recommendations": recommendations
    }


# =====================================
# 6. 모든 미사 순서별 검색
# =====================================

results = {}

for position, config in SEARCH_CONFIG.items():

    result = search_hymns(
        position,
        config
    )

    results[position] = result

    print(f"\n===== {position} 성가 =====")

    print(
        "추천에 반영된 전례문:",
        ", ".join(result["used_sections"]) or "없음"
    )

    print(
        "개별 유사도 분석 전례문:",
        ", ".join(result["analyzed_sections"]) or "없음"
    )

    if result["missing_sections"]:
        print(
            "원문 누락:",
            ", ".join(result["missing_sections"])
        )

    for rank, hymn in enumerate(
        result["recommendations"], 1
    ):

        print(
            f"\n{rank}. {hymn['hymn_id']} "
            f"{hymn['title']} "
            f"(최종 점수: {hymn['final_score']:.4f})"
        )

        # NEW: 개별 전례문별 분석 결과 출력
        for section, score in hymn[
            "section_similarity"
        ].items():

            print(
                f"   {section}: "
                f"{score['display_score']:.1f}점 "
                f"(코사인 유사도: "
                f"{score['cosine_similarity']:.4f})"
            )


# =====================================
# 7. 결과 저장
# =====================================

output_path = (
    raw_path.parent / "retrieved_hymns.json"
)

output_path.write_text(
    json.dumps(
        results,
        ensure_ascii=False,
        indent=2
    ),
    encoding="utf-8"
)

print(f"\n검색 결과 저장: {output_path}")
